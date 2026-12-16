import { roundMoney } from '../common/money';
import { Injectable, Logger, NotFoundException, ConflictException, Optional } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, computeFineBase } from '../notifications/fine-utils';
import { CapitalBooksService } from '../capital/capital-books.service';
import { usesCapitalBooks } from '../capital/capital-funding';
import { adminFeeAdvancesByUser } from '../capital/admin-fee-advances';
import { liquiditySavingsUsedByUser } from '../capital/liquidity-savings-used';
import { savingsPaymentBlocker } from '../groups/liquidity-savings';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { greetingFields, noticeRecipientsFor } from '../messaging/recipients';
import { fullNameSql } from '../common/member-name';
import { buildSavingsPaymentMemberMessage, buildSavingsPaymentPayerMessage } from './savings-payment-message';

// Panel de Suspensión: acciones para dar de baja a un socio sin corromper los totales
// del grupo -- liquidar ahorro contra deuda (internal_transfers), omitir cuotas
// pendientes congelando su multa, consolidar/condonar, y el log de acciones con undo
// todo-o-nada. Extraído verbatim de ChargesService (lógica idéntica). sendClosureReport
// se queda en ChargesService porque lo llama GroupsService al suspender.
const roundCents = roundMoney;

export interface SettleOptions {
    /** Solo estas personas pueden recibir el ahorro (sus deudas son el destino). */
    targetUserIds?: string[];
    /** Orden en que se usa el ahorro de cada persona; las no listadas, al final. */
    sourceUserOrder?: string[];
    /** Calcula todo dentro de la transacción y la deshace: no mueve dinero. */
    dryRun?: boolean;
    /**
     * Solo deudas ya vencidas (día de Ecuador posterior al vencimiento). El cobro al aval lo
     * usa: con los valores de todo el año creados en enero, sin esto el ahorro del aval pagaba
     * por adelantado las cuotas futuras del avalado.
     */
    onlyOverdue?: boolean;
    /** Datos extra para el registro de la acción (p. ej. guarantorId). */
    snapshotExtra?: Record<string, unknown>;
    /** Solo el ahorro de estas personas (el resto de linkedUserIds solo recibe). */
    sourceUserIds?: string[];
    /** Solo estos tipos de ahorro ('fee', 'agasajo'). Sin esto, los dos. */
    sourceTypes?: Array<'fee' | 'agasajo'>;
}

/** Resultado de «Pagar con ahorro» desde el panel de pago (docs/pagar-con-ahorro.md). */
export interface PayWithSavingsResult {
    preview: boolean;
    /** Ahorro de cuota que la persona elegida puede usar hoy. */
    available: number;
    /** Lo que falta de los cargos elegidos, con su multa al día. */
    debt: number;
    /** Lo que se paga (o se pagaría): el menor de los dos. */
    applied: number;
    paid: Array<{ id: string; type: string; period: string; covered: number; fine: number }>;
    actionId: string | null;
}

@Injectable()
export class ChargesSuspensionService {
    private readonly logger = new Logger(ChargesSuspensionService.name);

    constructor(
        private db: DatabaseService,
        @Optional() private capital?: CapitalBooksService,
        @Optional() private queue?: NotificationQueueService,
    ) { }

    /** Reloj real para la ventana de «Pagar con ahorro» (las pruebas lo fijan). */
    now: () => Date = () => new Date();

    // Panel de Suspensión (Fase 6): resuelve el grupo familiar plano de un socio a
    // partir de group_members.family_head_id -- mismo patrón que
    // MemberPaymentPanel.tsx getFamilyMembers en el frontend (jefe + dependientes
    // directos, sin resolver cadenas de más de un nivel, igual que el resto de la
    // app). Si el socio no tiene relación familiar, devuelve solo su propio id.
    private async resolveFamilyMemberIds(client: PoolClient, groupId: string, userId: string): Promise<string[]> {
        const res = await client.query(
            `WITH target AS (
                SELECT COALESCE(
                    (SELECT family_head_id FROM group_members WHERE group_id = $1 AND user_id = $2),
                    $2
                ) AS head_id
             )
             SELECT DISTINCT gm.user_id
             FROM group_members gm, target t
             WHERE gm.group_id = $1 AND (gm.user_id = t.head_id OR gm.family_head_id = t.head_id)`,
            [groupId, userId]
        );
        const ids = res.rows.map((r: any) => r.user_id);
        return ids.length > 0 ? ids : [userId];
    }

    // Panel de Suspensión, nivel 2: liquida ahorro (fee/agasajo pagados) contra deuda
    // pendiente de un socio, opcionalmente cruzando con otros miembros del grupo
    // (linkedUserIds). A diferencia de la versión anterior, esto NUNCA parte ni
    // reasigna voucher_allocations -- cada traspaso queda como una fila propia en
    // internal_transfers (ledger), y el cargo-fuente (la cuota de ahorro ya pagada)
    // no se toca en absoluto: su paid_amount/status permanecen exactamente como
    // estaban, así que un mes ya reportado como cobrado nunca se reabre. El "ahorro
    // reclamable" de una cuota se calcula restando lo que ya se transfirió antes
    // desde ella (SUM(internal_transfers.amount) por from_charge_id), no leyendo
    // voucher_allocations.
    //
    // linkedUserIds: si se pasa, define el conjunto exacto de socios cuyo ahorro se
    // puede usar como fuente y cuyas deudas pueden ser destino (validado contra
    // group_id) -- reemplaza tanto el caso individual ([anchorUserId]) como el caso
    // familiar (pasar el resultado de resolveFamilyMemberIds) con la misma función:
    // ya no hace falta un método separado para liquidación familiar. Si no se pasa,
    // el default sigue siendo la familia de anchorUserId (mismo comportamiento de
    // siempre para el caso común).
    //
    // chargeIds: selección puntual desde el modal "Pagar con ahorro" del Panel de
    // Suspensión -- si se pasa, solo esas deudas pueden ser destino del ahorro (el
    // resto de deudas pendientes queda intacto aunque el ahorro alcance). El orden
    // de pago (más antigua primero) y el "paga lo que alcance" ya son el
    // comportamiento del algoritmo -- restringir el universo de targets basta.
    async settleMemberSavings(
        groupId: string,
        anchorUserId: string,
        asOfDate?: string,
        settledBy?: string,
        chargeIds?: string[],
        linkedUserIds?: string[],
        options: SettleOptions = {},
    ) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            // Mismo candado que todo lo que gasta ahorro del grupo (egreso con ahorro, pago de
            // gestión, bolsas): sin él, dos acciones a la vez podían usar el mismo ahorro.
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`capital:${groupId}`]);

            let familyIds: string[];
            if (linkedUserIds && linkedUserIds.length > 0) {
                // Validar contra group_id: un admin no debería poder cruzar ahorro/deuda
                // con un user_id que no pertenece a este grupo, aunque el frontend ya
                // filtre la lista al armar el picker.
                const validRes = await client.query(
                    `SELECT user_id FROM group_members WHERE group_id = $1 AND user_id = ANY($2::uuid[])`,
                    [groupId, linkedUserIds]
                );
                familyIds = validRes.rows.map((r: any) => r.user_id);
                if (!familyIds.includes(anchorUserId)) familyIds.push(anchorUserId);
            } else {
                familyIds = await this.resolveFamilyMemberIds(client, groupId, anchorUserId);
            }

            const groupRes = await client.query('SELECT modules_config, capital_books FROM savings_groups WHERE id = $1', [groupId]);
            const groupConfig = groupRes.rows[0]?.modules_config || {};
            const capitalBooks = usesCapitalBooks((groupRes.rows[0] as { capital_books?: boolean } | undefined)?.capital_books) && this.capital;
            const now = asOfDate ? new Date(asOfDate) : new Date();

            const chargesRes = await client.query(
                `SELECT c.*, l.amount as loan_amount, l.interest_rate as loan_interest_rate
                 FROM charges c
                 LEFT JOIN loans l ON l.id = c.loan_id
                 WHERE c.group_id = $1 AND c.user_id = ANY($2::uuid[])
                 FOR UPDATE OF c`,
                [groupId, familyIds]
            );

            const chargeIdsInScope = chargesRes.rows.map((c: any) => c.id);
            const transferredRes = chargeIdsInScope.length > 0
                ? await client.query(
                    `SELECT from_charge_id, SUM(amount) as total FROM internal_transfers
                     WHERE from_charge_id = ANY($1::uuid[]) GROUP BY from_charge_id`,
                    [chargeIdsInScope]
                )
                : { rows: [] };
            const transferredByCharge = new Map<string, number>(
                transferredRes.rows.map((r: any) => [r.from_charge_id, roundCents(parseFloat(r.total))])
            );

            // Cobro al aval (docs/familias-y-avales.md): primero el ahorro del avalado, luego el
            // del aval — sourceUserOrder fija ese orden; dentro de cada persona, más antiguo primero.
            const sourceRank = (userId: string) => {
                const index = options.sourceUserOrder?.indexOf(userId) ?? -1;
                return index < 0 ? Number.MAX_SAFE_INTEGER : index;
            };
            const sourceTypes: string[] = options.sourceTypes ?? ['fee', 'agasajo'];
            const sources = chargesRes.rows
                .filter((c: any) => sourceTypes.includes(c.type) && c.status === 'paid')
                .filter((c: { user_id: string }) => !options.sourceUserIds || options.sourceUserIds.includes(c.user_id))
                .sort((a: any, b: any) => sourceRank((a as { user_id: string }).user_id) - sourceRank((b as { user_id: string }).user_id) || String(a.period || '').localeCompare(String(b.period || '')))
                .map((c: any) => ({
                    charge: c,
                    // Ahorro reclamable = monto total de la cuota (ya pagada) menos lo que
                    // ya se transfirió antes desde ella -- la fila del cargo nunca cambia,
                    // así que esto es lo único que rastrea "cuánto queda disponible".
                    remaining: roundCents(parseFloat(c.amount) - (transferredByCharge.get(c.id) || 0)),
                }))
                .filter((s: any) => s.remaining > 0);

            // Grupos con bolsas de capital (docs/ahorro-extra.md): el ahorro de cuota y agasajo
            // puede estar PRESTADO a otros socios. Solo se cruza lo que está libre en caja; lo
            // prestado se podrá cruzar cuando vuelva. Sin este tope, la bolsa quedaba con dinero
            // libre negativo (se usaba dos veces el mismo dinero; lo encontró la simulación 2027).
            // Gestión cubierta con el ahorro y aún no pagada (docs/pago-de-gestion.md): ese ahorro ya
            // se entregó a la administración y no se puede volver a usar. Con bolsas de capital ya
            // viene descontado del dinero libre; sin bolsas se descuenta aquí, de las cuotas más
            // recientes hacia atrás.
            if (!capitalBooks) {
                const advances = await adminFeeAdvancesByUser(client, groupId);
                const used = new Map<string, number>();
                for (const [userId, advance] of advances) {
                    used.set(`${userId}|fee`, advance.fee);
                    used.set(`${userId}|agasajo`, advance.agasajo);
                }
                // Ahorro de cuota ya usado para pagar egresos no oficiales: tampoco se reutiliza.
                for (const [userId, spent] of await liquiditySavingsUsedByUser(client, groupId)) {
                    used.set(`${userId}|fee`, roundCents((used.get(`${userId}|fee`) ?? 0) + spent));
                }
                const newestFirst = [...sources].sort((a: any, b: any) => String(b.charge.period || '').localeCompare(String(a.charge.period || '')));
                for (const source of newestFirst) {
                    const key = `${source.charge.user_id}|${source.charge.type}`;
                    const take = roundCents(Math.min(source.remaining, used.get(key) ?? 0));
                    if (take <= 0) continue;
                    source.remaining = roundCents(source.remaining - take);
                    used.set(key, roundCents((used.get(key) ?? 0) - take));
                }
                for (let i = sources.length - 1; i >= 0; i--) if (sources[i].remaining <= 0) sources.splice(i, 1);
            }

            let lentSavings = 0;
            if (capitalBooks) {
                await this.capital!.lockGroup(client, groupId);
                const books = await this.capital!.loadBooks(client, groupId);
                const freeLeft = new Map<string, number>();
                for (const userId of familyIds) {
                    for (const bucket of ['fee', 'agasajo'] as const) {
                        freeLeft.set(`${userId}|${bucket}`, Math.max(0, (books.members[userId]?.[bucket]?.free ?? 0) / 100));
                    }
                }
                for (const source of sources) {
                    const charge = source.charge as { user_id: string; type: string };
                    const key = `${charge.user_id}|${charge.type}`;
                    const cap = roundCents(freeLeft.get(key) ?? 0);
                    const usable = roundCents(Math.min(source.remaining, cap));
                    lentSavings = roundCents(lentSavings + source.remaining - usable);
                    source.remaining = usable;
                    freeLeft.set(key, roundCents(cap - usable));
                }
                for (let i = sources.length - 1; i >= 0; i--) if (sources[i].remaining <= 0) sources.splice(i, 1);
            }

            const targets = chargesRes.rows
                .filter((c: any) => ['fee', 'agasajo', 'adminFee', 'loan_payment', 'loan_capital', 'loan_interest', 'fine'].includes(c.type) && ['pending', 'partial'].includes(c.status))
                .filter((c: any) => !chargeIds || chargeIds.includes(c.id))
                .filter((c: { user_id: string }) => !options.targetUserIds || options.targetUserIds.includes(c.user_id))
                .filter((c: { due_date: string | Date | null }) => !options.onlyOverdue || (!!c.due_date && calculateDaysOverdue(new Date(c.due_date), now) > 0))
                // Sin chargeIds (liquidación automática de todo lo pendiente): más antigua
                // primero. Con chargeIds (el admin eligió puntualmente qué pagar desde el
                // modal): respetar el orden exacto en que las seleccionó -- el ahorro se
                // reparte en ese orden, no por fecha.
                .sort((a: any, b: any) => chargeIds
                    ? chargeIds.indexOf(a.id) - chargeIds.indexOf(b.id)
                    : new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
                .map((c: any) => {
                    // paid_amount puede incluir una multa YA cobrada (fine_amount) -- restarla
                    // evita confundir "multa preservada" con "base ya pagada" y subestimar lo
                    // que falta.
                    const remainingBase = roundCents(parseFloat(c.amount) - (parseFloat(c.paid_amount || 0) - parseFloat(c.fine_amount || 0)));
                    const fineBefore = roundCents(Number((c as { fine_amount?: string | null }).fine_amount || 0));
                    let fine = 0;
                    if (!c.interest_waived && checkOverdue({ type: c.type, status: c.status, due_date: c.due_date }, now)) {
                        const days = calculateDaysOverdue(new Date(c.due_date), now);
                        const fineConfig = getFineConfig(c.type, c.rules_config ?? groupConfig);
                        // Fórmula única: ver fine-utils.ts computeFineBase
                        const fineBase = computeFineBase(c, (c.loan_amount && Number(c.loan_amount) > 0) ? { amount: c.loan_amount, interest_rate: c.loan_interest_rate } : null);
                        // Solo la multa que falta: la ya cobrada (fine_amount, de un abono anterior)
                        // no se vuelve a cobrar. Mismo criterio que computeLiveFineForCharge.outstanding.
                        fine = roundCents(Math.max(0, calculateFineFromDays(fineBase, days, fineConfig) - fineBefore));
                    }
                    return { charge: c, owed: roundCents(remainingBase + fine), fine, remainingBase, fineBefore };
                })
                .filter((t: any) => t.owed > 0);

            const favorBefore = roundCents(sources.reduce((s: number, x: any) => s + x.remaining, 0));
            const debtBefore = roundCents(targets.reduce((s: number, x: any) => s + x.owed, 0));
            const netAfter = roundCents(favorBefore - debtBefore);
            const offsetBudget = roundCents(Math.min(favorBefore, debtBefore));

            if (offsetBudget <= 0) {
                await client.query('ROLLBACK');
                return { applied: 0, favorBefore, debtBefore, netAfter, lentSavings, touchedSources: [], touchedTargets: [], linkedUserIds: familyIds, bySourceUser: {} as Record<string, number>, actionId: null as string | null };
            }

            let sIdx = 0, tIdx = 0;
            let sourceLeft = sources[0]?.remaining || 0;
            let targetLeft = targets[0]?.owed || 0;
            // Multa del target actual aún sin "asignar" a ninguna fila de internal_transfers
            // -- no importa a qué chunk específico se la carguemos (varios chunks/fuentes
            // pueden financiar el mismo target), solo que la suma de fine_amount de sus filas
            // termine dando t.fine. Se carga en los primeros chunks hasta agotarla.
            let targetFineLeft = targets[0]?.fine || 0;
            let remainingBudget = offsetBudget;

            const touchedSources: any[] = [];
            const touchedTargets: any[] = [];
            const transferIds: string[] = [];
            // Cuánto salió del ahorro de cada persona (para el cobro al aval y su aviso).
            const bySourceUser: Record<string, number> = {};
            // Snapshot para deshacer (undoSettleSavings): solo hace falta registrar los
            // cambios del lado destino -- el lado fuente nunca se modifica, así que no hay
            // nada que restaurar ahí. Deshacer un traspaso es simplemente borrar sus filas
            // de internal_transfers y devolver el cargo-destino a su estado "before".
            const chargeChanges: any[] = [];

            const finalizeTarget = async () => {
                const t = targets[tIdx];
                const newPaid = roundCents(parseFloat(t.charge.paid_amount || 0) + t.owed);
                // fine_amount acumula: la multa de abonos anteriores más la que se cobra ahora
                // (el libro exige fine_amount = Σ multas de comprobantes + Σ multas de traspasos).
                const newFine = roundCents(t.fineBefore + t.fine);
                await client.query(
                    `UPDATE charges SET paid_amount = $1, fine_amount = $2, status = 'paid', paid_at = $3, updated_at = NOW() WHERE id = $4`,
                    [newPaid.toFixed(2), newFine.toFixed(2), now, t.charge.id]
                );
                touchedTargets.push({ id: t.charge.id, userId: t.charge.user_id, type: t.charge.type, period: t.charge.period, covered: t.owed, fine: t.fine });
                chargeChanges.push({
                    id: t.charge.id,
                    paidAmountBefore: roundCents(parseFloat(t.charge.paid_amount || 0)),
                    statusBefore: t.charge.status,
                    fineAmountBefore: roundCents(parseFloat(t.charge.fine_amount || 0)),
                    paidAtBefore: t.charge.paid_at,
                    paidAmountAfter: newPaid,
                    statusAfter: 'paid',
                    fineAmountAfter: newFine,
                    paidAtAfter: now.toISOString(),
                });
            };

            while (remainingBudget > 0 && sIdx < sources.length && tIdx < targets.length) {
                const chunk = roundCents(Math.min(sourceLeft, targetLeft, remainingBudget));
                if (chunk <= 0) break;

                const src = sources[sIdx].charge;
                const tgt = targets[tIdx].charge;
                const fineChunk = roundCents(Math.min(chunk, targetFineLeft));
                const insertRes = await client.query(
                    `INSERT INTO internal_transfers (group_id, from_charge_id, to_charge_id, from_user_id, to_user_id, from_type, to_type, amount, fine_amount, date)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
                    [groupId, src.id, tgt.id, src.user_id, tgt.user_id, src.type, tgt.type, chunk.toFixed(2), fineChunk.toFixed(2), now]
                );
                transferIds.push(insertRes.rows[0].id);
                const sourceUser = (src as { user_id: string }).user_id;
                bySourceUser[sourceUser] = roundCents((bySourceUser[sourceUser] || 0) + chunk);

                sourceLeft = roundCents(sourceLeft - chunk);
                targetLeft = roundCents(targetLeft - chunk);
                targetFineLeft = roundCents(targetFineLeft - fineChunk);
                remainingBudget = roundCents(remainingBudget - chunk);

                if (sourceLeft <= 0) {
                    touchedSources.push({ id: src.id, userId: src.user_id, type: src.type, period: src.period });
                    sIdx++;
                    if (sIdx < sources.length) sourceLeft = sources[sIdx].remaining;
                }

                if (targetLeft <= 0) {
                    await finalizeTarget();
                    tIdx++;
                    if (tIdx < targets.length) {
                        targetLeft = targets[tIdx].owed;
                        targetFineLeft = targets[tIdx].fine;
                    }
                }
            }

            // El ahorro se agotó (o se llegó al presupuesto elegido) a mitad de un target:
            // finalizeTarget() nunca se llamó para él porque nunca bajó a 0, así que las filas
            // de internal_transfers que ya se insertaron para ese target quedaban huérfanas --
            // el dinero se restaba bien del lado fuente (ahorro reclamable), pero el cargo
            // destino seguía viéndose 100% pending/paid_amount=0 en todos lados (Pagos,
            // Suspensión, "Deudas Pendientes"). Se persiste el avance parcial acumulado. No se
            // toca fine_amount aquí -- igual que un pago parcial normal por voucher, la multa
            // de un cargo 'partial' se sigue calculando en vivo, nunca se guarda hasta que el
            // cargo quede 100% pagado (ver finalizeTarget).
            if (tIdx < targets.length && targetLeft < targets[tIdx].owed) {
                const t = targets[tIdx];
                const appliedAmount = roundCents(t.owed - targetLeft);
                if (appliedAmount > 0) {
                    const newPaid = roundCents(parseFloat(t.charge.paid_amount || 0) + appliedAmount);
                    // La multa se cobra primero (fineChunk en los traspasos): lo cobrado de ella va a
                    // fine_amount, como en un abono por comprobante. Antes quedaba solo en los
                    // traspasos y el libro marcaba «multa_distinta_de_asignada».
                    const finePaidNow = roundCents(t.fine - targetFineLeft);
                    const newFine = roundCents(t.fineBefore + finePaidNow);
                    await client.query(
                        `UPDATE charges SET paid_amount = $1, fine_amount = $2, status = 'partial', updated_at = NOW() WHERE id = $3`,
                        [newPaid.toFixed(2), newFine.toFixed(2), t.charge.id]
                    );
                    touchedTargets.push({ id: t.charge.id, userId: t.charge.user_id, type: t.charge.type, period: t.charge.period, covered: appliedAmount, fine: finePaidNow });
                    chargeChanges.push({
                        id: t.charge.id,
                        paidAmountBefore: roundCents(parseFloat(t.charge.paid_amount || 0)),
                        statusBefore: t.charge.status,
                        fineAmountBefore: roundCents(parseFloat(t.charge.fine_amount || 0)),
                        paidAtBefore: t.charge.paid_at,
                        paidAmountAfter: newPaid,
                        statusAfter: 'partial',
                        fineAmountAfter: newFine,
                        paidAtAfter: t.charge.paid_at,
                    });
                }
            }

            const logRes = await client.query(
                `INSERT INTO member_action_log (group_id, user_id, action_type, snapshot, performed_by)
                 VALUES ($1, $2, 'settle_savings', $3, $4) RETURNING id`,
                [groupId, anchorUserId, JSON.stringify({ linkedUserIds: familyIds, transferIds, chargeChanges, ...(options.snapshotExtra || {}) }), settledBy || null]
            );
            if (transferIds.length > 0) {
                await client.query(
                    `UPDATE internal_transfers SET action_id = $1 WHERE id = ANY($2::uuid[])`,
                    [logRes.rows[0].id, transferIds]
                );
            }

            await client.query(
                `INSERT INTO member_settlements (group_id, user_id, applied_amount, favor_before, debt_before, net_after, settled_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [groupId, anchorUserId, offsetBudget, favorBefore, debtBefore, netAfter, settledBy || null]
            );

            // Vista previa: el mismo cálculo exacto, deshecho al final.
            await client.query(options.dryRun ? 'ROLLBACK' : 'COMMIT');
            const actionId = options.dryRun ? null : (logRes.rows[0] as { id: string }).id;
            return { applied: offsetBudget, favorBefore, debtBefore, netAfter, lentSavings, touchedSources, touchedTargets, linkedUserIds: familyIds, bySourceUser, actionId };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    /**
     * «Pagar con ahorro» desde el panel de pago (docs/pagar-con-ahorro.md, decisión del usuario
     * 15 dic 2026): paga los cargos elegidos de un socio con el ahorro de CUOTA de una persona del
     * grupo (él mismo u otra). Es el mismo traspaso de la Suspensión (internal_transfers, se deshace
     * igual), con las reglas de pagar un egreso con ahorro: solo desde diciembre del ciclo, nunca
     * con el cierre aprobado ni en grupos con bolsas de capital. No entra dinero a la caja: el
     * ahorro ya estaba ahí; el cierre le devuelve a esa persona lo que use menos.
     */
    async payWithSavings(groupId: string, userId: string, input: { sourceUserId: string; chargeIds: string[]; preview?: boolean }, performedBy?: string): Promise<PayWithSavingsResult> {
        const blocker = await this.payWithSavingsBlocker(groupId);
        if (blocker) throw new ConflictException(blocker);
        const members = await this.db.query(
            'SELECT user_id FROM group_members WHERE group_id = $1 AND user_id = ANY($2::uuid[])',
            [groupId, [userId, input.sourceUserId]],
        );
        const found = new Set((members.rows as Array<{ user_id: string }>).map((r) => r.user_id));
        if (!found.has(userId) || !found.has(input.sourceUserId)) throw new NotFoundException('Las dos personas tienen que ser socias de este grupo');
        const result = await this.settleMemberSavings(groupId, userId, undefined, performedBy, input.chargeIds, [userId, input.sourceUserId], {
            targetUserIds: [userId],
            sourceUserIds: [input.sourceUserId],
            sourceTypes: ['fee'],
            dryRun: input.preview === true,
            snapshotExtra: { kind: 'pay_with_savings', sourceUserId: input.sourceUserId },
        });
        if (input.preview !== true && result.actionId && result.applied > 0) {
            void this.notifySavingsPayment(result.actionId).catch((error: Error) =>
                this.logger.error(`Aviso de pago con ahorro falló (${result.actionId}): ${error.message}`));
        }
        return {
            preview: input.preview === true,
            available: result.favorBefore,
            debt: result.debtBefore,
            applied: result.applied,
            paid: (result.touchedTargets as Array<{ id: string; type: string; period: string; covered: number; fine: number }>)
                .map(({ id, type, period, covered, fine }) => ({ id, type, period, covered, fine })),
            actionId: result.actionId,
        };
    }

    /**
     * Avisos por WhatsApp de un «Pagar con ahorro» (docs/pagar-con-ahorro.md): la confirmación del
     * pago a quien debía (o a quien recibe sus avisos) y, si el ahorro era de otra persona, cuánto
     * se tomó de su ahorro. Idempotente por `receipt_key` (se puede llamar otra vez sin duplicar);
     * no avisa una acción deshecha. Devuelve cuántos mensajes nuevos quedaron en cola.
     */
    async notifySavingsPayment(actionId: string): Promise<{ queued: number }> {
        if (!this.queue) return { queued: 0 };
        const actionRes = await this.db.query(
            `SELECT l.id, l.group_id, l.user_id, l.undone_at, l.snapshot ->> 'kind' AS kind, l.snapshot ->> 'sourceUserId' AS source_id,
                    g.name AS group_name
             FROM member_action_log l JOIN savings_groups g ON g.id = l.group_id
             WHERE l.id = $1`,
            [actionId],
        );
        const action = actionRes.rows[0] as { group_id: string; user_id: string; undone_at: Date | null; kind: string | null; source_id: string | null; group_name: string } | undefined;
        if (!action || action.kind !== 'pay_with_savings') throw new NotFoundException('No es un pago con ahorro');
        if (action.undone_at) throw new ConflictException('Ese pago con ahorro se deshizo: no se avisa');
        const transfers = await this.db.query(
            `SELECT c.type, c.period, it.amount FROM internal_transfers it JOIN charges c ON c.id = it.to_charge_id
             WHERE it.action_id = $1 ORDER BY c.due_date, c.period`,
            [actionId],
        );
        const items = (transfers.rows as Array<{ type: string; period: string; amount: string }>)
            .map((r) => ({ type: r.type, period: r.period, amount: Number(r.amount) }));
        const amount = roundCents(items.reduce((sum, item) => sum + item.amount, 0));
        if (amount <= 0) return { queued: 0 };
        const owedRes = await this.db.query(
            `SELECT COALESCE(SUM(GREATEST(c.amount - (COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)), 0)), 0) AS owed
             FROM charges c WHERE c.group_id = $1 AND c.user_id = $2 AND c.status IN ('pending', 'partial')`,
            [action.group_id, action.user_id],
        );
        const stillOwed = roundCents(Number((owedRes.rows[0] as { owed: string }).owed));
        const sourceId = action.source_id && action.source_id !== action.user_id ? action.source_id : null;
        const names = await this.db.query(`SELECT u.id, ${fullNameSql('u')} AS full_name FROM users u WHERE u.id = ANY($1::uuid[])`,
            [[action.user_id, ...(sourceId ? [sourceId] : [])]]);
        const nameOf = new Map((names.rows as Array<{ id: string; full_name: string }>).map((r) => [r.id, r.full_name]));

        let queued = 0;
        const send = async (userId: string, role: 'member' | 'payer', text: (reader: ReturnType<typeof greetingFields>) => string) => {
            for (const reader of await noticeRecipientsFor(this.db, action.group_id, userId)) {
                const message = text(greetingFields(reader));
                const log = await this.db.query(
                    `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
                     VALUES ($1, $2, $3, $4, 'custom', $5, $6, 'queued', $7)
                     ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
                    [action.group_id, userId, nameOf.get(userId) ?? null, reader.phone,
                        role === 'member' ? 'savings_payment' : 'savings_payment_payer', message,
                        `savings-pay:${actionId}:${role}:${reader.phoneKey}`],
                );
                const logId = (log.rows[0] as { id: string } | undefined)?.id;
                if (!logId) continue;
                await this.queue!.enqueue(reader.phone, message, async () => { }, { logIds: [logId] });
                queued++;
            }
        };
        await send(action.user_id, 'member', (reader) => buildSavingsPaymentMemberMessage({
            ...reader, groupName: action.group_name, payerName: sourceId ? nameOf.get(sourceId) ?? null : null,
            amount, items, stillOwed,
        }));
        if (sourceId) {
            await send(sourceId, 'payer', (reader) => buildSavingsPaymentPayerMessage({
                ...reader, groupName: action.group_name, memberName: nameOf.get(action.user_id) ?? 'otro socio', amount,
            }));
        }
        return { queued };
    }

    /** Por qué hoy no se puede pagar con ahorro en este grupo (null = sí se puede). Reloj real. */
    async payWithSavingsBlocker(groupId: string): Promise<string | null> {
        const groupRes = await this.db.query('SELECT id, cycle_year, capital_books FROM savings_groups WHERE id = $1', [groupId]);
        const group = groupRes.rows[0] as { id: string; cycle_year: number; capital_books?: boolean } | undefined;
        if (!group) throw new NotFoundException('Grupo no encontrado');
        const closeout = await this.db.query('SELECT status FROM annual_closeouts WHERE group_id = $1 AND year = $2', [group.id, group.cycle_year]);
        return savingsPaymentBlocker({
            cycleYear: Number(group.cycle_year),
            capitalBooks: group.capital_books === true,
            closeoutStatus: (closeout.rows[0] as { status: string } | undefined)?.status ?? null,
            now: this.now(),
        });
    }

    // Panel de Suspensión: borra los aportes (type='fee') pendientes/parciales de un
    // socio que ya no va a participar -- nunca preventivo/futuro, exactamente lo que
    // hoy le falta por pagar. Misma regla que deleteCharge (no se toca un cargo con
    // pagos ya aplicados vía voucher_allocations), pero en lote: los que sí tienen
    // pago se reportan como omitidos en vez de abortar todo el borrado, porque el
    // admin puede tener una mezcla de cuotas limpias y cuotas con abono parcial.
    // chargeIds: selección puntual hecha por el admin desde el modal de detalle por
    // ítem (Aportes/Agasajo/Administrativo) en el Panel de Suspensión -- ya no borra
    // "todos los pendientes" de un tipo, solo los cargos elegidos explícitamente.
    async deletePendingFeesForMember(groupId: string, userId: string, chargeIds: string[], performedBy?: string, asOfDate?: string): Promise<{ deleted: number; skipped: { id: string; period: string }[]; frozenFines: number }> {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            // SELECT * (no solo id/período): la fila completa es el snapshot que permite
            // deshacer -- reinsertarla idéntica, con su mismo id, si el admin se equivoca.
            const candidatesRes = await client.query(
                `SELECT * FROM charges
                 WHERE group_id = $1 AND user_id = $2 AND type IN ('fee', 'agasajo', 'adminFee')
                   AND status IN ('pending', 'partial') AND id = ANY($3::uuid[])
                 FOR UPDATE`,
                [groupId, userId, chargeIds]
            );

            const skipped: { id: string; period: string }[] = [];
            const toDelete: any[] = [];
            for (const row of candidatesRes.rows) {
                // Con pago, o gestión ya entregada a la administración (docs/pago-de-gestion.md):
                // esa gestión la cubrió su ahorro y sigue pendiente, no se omite.
                // También con ahorro recibido (internal_transfers): borrarla dejaba el traspaso
                // sin destino y ese ahorro se perdía (auditoría 2026-12).
                const allocRes = await client.query(
                    `SELECT 1 WHERE EXISTS (SELECT 1 FROM voucher_allocations WHERE charge_id = $1)
                                 OR EXISTS (SELECT 1 FROM internal_transfers WHERE to_charge_id = $1 OR from_charge_id = $1)
                                 OR EXISTS (SELECT 1 FROM admin_fee_payout_items WHERE charge_id = $1)`, [row.id]);
                if (allocRes.rows.length > 0) {
                    skipped.push({ id: row.id, period: row.period });
                    continue;
                }
                toDelete.push(row);
            }

            // La multa de una cuota pendiente nunca vive en su propia fila -- se calcula
            // en vivo desde due_date (ver fine-utils.ts). Si se borra la cuota sin más, esa
            // penalización ya devengada desaparece silenciosamente. En vez de eso, se
            // "congela" en un cargo type='fine' nuevo (monto fijo, no vuelve a generar
            // multa sobre sí mismo -- ver getFineConfig) que queda pendiente de cobro
            // aparte, como cualquier otro cargo.
            const frozenFines: any[] = [];
            if (toDelete.length > 0) {
                const groupRes = await client.query('SELECT modules_config FROM savings_groups WHERE id = $1', [groupId]);
                const groupConfig = groupRes.rows[0]?.modules_config || {};
                const now = asOfDate ? new Date(asOfDate) : new Date();

                for (const charge of toDelete) {
                    if (charge.interest_waived) continue;
                    if (!checkOverdue({ type: charge.type, status: charge.status, due_date: charge.due_date }, now)) continue;
                    const remainingBase = roundCents(parseFloat(charge.amount) - (parseFloat(charge.paid_amount || 0) - parseFloat(charge.fine_amount || 0)));
                    const days = calculateDaysOverdue(new Date(charge.due_date), now);
                    const fineConfig = getFineConfig(charge.type, charge.rules_config ?? groupConfig);
                    const fine = roundCents(calculateFineFromDays(remainingBase, days, fineConfig));
                    if (fine <= 0) continue;

                    // period propio (no el de la cuota original): "type='fine'" comparte la
                    // restricción UNIQUE(group_id,user_id,period,type) con todos los demás
                    // cargos -- si dos cuotas de tipos distintos del mismo período se omiten
                    // juntas, ambas generarían type='fine' con el mismo período y chocarían.
                    const finePeriod = `${charge.period}-multa-${charge.type}`;
                    const insertRes = await client.query(
                        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount, notes, created_at, updated_at)
                         VALUES ($1, $2, 'fine', $3, NOW(), $4, 'pending', 0, $5, NOW(), NOW())
                         RETURNING *`,
                        [groupId, userId, fine.toFixed(2), finePeriod, `Multa congelada -- cuota omitida de ${charge.period}`]
                    );
                    frozenFines.push(insertRes.rows[0]);
                }
            }

            if (toDelete.length > 0) {
                await client.query('DELETE FROM charges WHERE id = ANY($1::uuid[])', [toDelete.map(c => c.id)]);
                await client.query(
                    `INSERT INTO member_action_log (group_id, user_id, action_type, snapshot, performed_by)
                     VALUES ($1, $2, 'delete_pending_fees', $3, $4)`,
                    [groupId, userId, JSON.stringify({ charges: toDelete, frozenFines }), performedBy || null]
                );
            }

            await client.query('COMMIT');
            return { deleted: toDelete.length, skipped, frozenFines: frozenFines.length };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // Panel de Suspensión (Fase 5): historial de acciones deshacibles de un socio,
    // más recientes primero.
    async getMemberActionLog(groupId: string, userId: string) {
        const res = await this.db.query(
            `SELECT * FROM member_action_log WHERE group_id = $1 AND user_id = $2 ORDER BY performed_at DESC LIMIT 50`,
            [groupId, userId]
        );
        return res.rows;
    }

    // Deshace una entrada de member_action_log según su action_type. Todo o nada:
    // si el estado actual de cualquier cargo/allocation tocado ya no coincide con
    // el snapshot "after" guardado (alguien pagó algo, se generaron cuotas nuevas,
    // etc.), se aborta la transacción completa sin modificar nada.
    async undoMemberAction(actionLogId: string, undoneBy?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            const logRes = await client.query('SELECT * FROM member_action_log WHERE id = $1 FOR UPDATE', [actionLogId]);
            if (logRes.rows.length === 0) {
                await client.query('ROLLBACK');
                throw new NotFoundException('Registro de acción no encontrado');
            }
            const log = logRes.rows[0];
            if (log.undone_at) {
                await client.query('ROLLBACK');
                throw new ConflictException('Esta acción ya fue deshecha anteriormente.');
            }
            const snapshot = log.snapshot;

            if (log.action_type === 'delete_pending_fees') {
                await this.undoDeletePendingFees(client, snapshot);
            } else if (log.action_type === 'waive_interest') {
                await this.undoWaiveInterest(client, snapshot);
            } else if (log.action_type === 'settle_savings') {
                await this.undoSettleSavings(client, snapshot);
            } else if (log.action_type === 'consolidate_loan_capital') {
                await this.undoConsolidateLoanCapital(client, snapshot);
            } else {
                await client.query('ROLLBACK');
                throw new ConflictException(`Tipo de acción desconocido: ${log.action_type}`);
            }

            await client.query(
                `UPDATE member_action_log SET undone_at = NOW(), undone_by = $1 WHERE id = $2`,
                [undoneBy || null, actionLogId]
            );

            await client.query('COMMIT');
            return { success: true };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    private async undoDeletePendingFees(client: PoolClient, snapshot: { charges: any[]; frozenFines?: any[] }) {
        for (const charge of snapshot.charges) {
            const conflictRes = await client.query(
                `SELECT 1 FROM charges WHERE group_id = $1 AND user_id = $2 AND period = $3 AND type = $4 AND id != $5`,
                [charge.group_id, charge.user_id, charge.period, charge.type, charge.id]
            );
            if (conflictRes.rows.length > 0) {
                throw new ConflictException(
                    `No se puede deshacer: ya existe otro cargo de tipo '${charge.type}' para el periodo ${charge.period} de este socio (se generaron cuotas nuevas desde que se eliminó).`
                );
            }
        }
        // Las multas que se congelaron como cargos nuevos también deben deshacerse --
        // si el admin ya cobró o tocó esa multa, no se puede deshacer (mismo criterio
        // todo-o-nada: aquí se traduce en "debe seguir intacta, pending, sin pagos").
        for (const fine of snapshot.frozenFines || []) {
            const currentRes = await client.query('SELECT status, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [fine.id]);
            if (currentRes.rows.length === 0) {
                throw new ConflictException(`No se puede deshacer: la multa congelada ${fine.id} ya no existe.`);
            }
            const current = currentRes.rows[0];
            if (current.status !== 'pending' || roundCents(parseFloat(current.paid_amount || 0)) !== 0) {
                throw new ConflictException(
                    `No se puede deshacer: la multa congelada del periodo ${fine.period} ya fue tocada (ej. se registró un pago) desde que se generó.`
                );
            }
            const allocRes = await client.query('SELECT 1 FROM voucher_allocations WHERE charge_id = $1 LIMIT 1', [fine.id]);
            if (allocRes.rows.length > 0) {
                throw new ConflictException(`No se puede deshacer: la multa congelada del periodo ${fine.period} ya tiene un comprobante aplicado.`);
            }
        }
        for (const fine of snapshot.frozenFines || []) {
            await client.query('DELETE FROM charges WHERE id = $1', [fine.id]);
        }
        for (const charge of snapshot.charges) {
            await client.query(
                `INSERT INTO charges (id, group_id, user_id, type, amount, due_date, period, status, paid_at, paid_amount, fine_amount, notes, created_at, updated_at, voucher_url, loan_id, interest_waived, rules_config)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
                [
                    charge.id, charge.group_id, charge.user_id, charge.type, charge.amount, charge.due_date,
                    charge.period, charge.status, charge.paid_at, charge.paid_amount, charge.fine_amount,
                    charge.notes, charge.created_at, charge.updated_at, charge.voucher_url, charge.loan_id,
                    charge.interest_waived, charge.rules_config ?? null,
                ]
            );
        }
    }

    private async undoWaiveInterest(client: PoolClient, snapshot: { loanId: string; charges: any[] }) {
        for (const c of snapshot.charges) {
            const currentRes = await client.query('SELECT amount, status, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [c.id]);
            if (currentRes.rows.length === 0) {
                throw new ConflictException(`No se puede deshacer: la cuota ${c.id} ya no existe.`);
            }
            const current = currentRes.rows[0];
            const matches = roundCents(parseFloat(current.amount)) === roundCents(c.amountAfter)
                && current.status === c.statusAfter
                && roundCents(parseFloat(current.paid_amount || 0)) === roundCents(c.paidAmountAfter);
            if (!matches) {
                throw new ConflictException(
                    `No se puede deshacer: la cuota ${c.id} cambió desde que se condonó el interés (ej. se registró un pago). Estado actual distinto al esperado.`
                );
            }
        }
        for (const c of snapshot.charges) {
            const newStatus = roundCents(c.paidAmountAfter) >= roundCents(c.amountBefore) ? 'paid' : (c.paidAmountAfter > 0 ? 'partial' : 'pending');
            await client.query(
                `UPDATE charges SET amount = $1, interest_waived = false, status = $2, updated_at = NOW() WHERE id = $3`,
                [c.amountBefore.toFixed(2), newStatus, c.id]
            );
        }
    }

    // Deshace consolidateLoanCapital (LoansService): valida que la cuota consolidada
    // siga intacta (sin pagos ni comprobantes nuevos desde que se creó), la borra, y
    // reinserta cada cuota de capital original con su id -- mismo criterio que
    // undoDeletePendingFees para los conflictos de período/tipo.
    private async undoConsolidateLoanCapital(client: PoolClient, snapshot: { loanId: string; deletedCharges: any[]; insertedChargeId: string }) {
        const currentRes = await client.query('SELECT status, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [snapshot.insertedChargeId]);
        if (currentRes.rows.length === 0) {
            throw new ConflictException('No se puede deshacer: la cuota de capital consolidada ya no existe.');
        }
        const current = currentRes.rows[0];
        if (current.status !== 'pending' || roundCents(parseFloat(current.paid_amount || 0)) !== 0) {
            throw new ConflictException('No se puede deshacer: la cuota de capital consolidada ya fue tocada (ej. se registró un pago) desde que se creó.');
        }
        const allocRes = await client.query('SELECT 1 FROM voucher_allocations WHERE charge_id = $1 LIMIT 1', [snapshot.insertedChargeId]);
        if (allocRes.rows.length > 0) {
            throw new ConflictException('No se puede deshacer: la cuota de capital consolidada ya tiene un comprobante aplicado.');
        }

        // La propia cuota consolidada (insertedChargeId) toma el period de la cuota
        // pendiente más antigua que se consolidó (ver consolidateLoanCapital) -- así que
        // SIEMPRE aparece como "conflicto" de esa cuota en particular si no se excluye
        // explícitamente, aunque no sea un cargo generado por otra operación. Se excluye
        // aparte del id de cada cargo a restaurar.
        for (const charge of snapshot.deletedCharges) {
            const conflictRes = await client.query(
                `SELECT 1 FROM charges WHERE group_id = $1 AND user_id = $2 AND period = $3 AND type = $4 AND id != $5 AND id != $6`,
                [charge.group_id, charge.user_id, charge.period, charge.type, charge.id, snapshot.insertedChargeId]
            );
            if (conflictRes.rows.length > 0) {
                throw new ConflictException(
                    `No se puede deshacer: ya existe otro cargo de tipo '${charge.type}' para el periodo ${charge.period} de este socio (se generaron cuotas nuevas desde que se consolidó).`
                );
            }
        }

        await client.query('DELETE FROM charges WHERE id = $1', [snapshot.insertedChargeId]);
        for (const charge of snapshot.deletedCharges) {
            await client.query(
                `INSERT INTO charges (id, group_id, user_id, type, amount, due_date, period, status, paid_at, paid_amount, fine_amount, notes, created_at, updated_at, voucher_url, loan_id, interest_waived, rules_config)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
                [
                    charge.id, charge.group_id, charge.user_id, charge.type, charge.amount, charge.due_date,
                    charge.period, charge.status, charge.paid_at, charge.paid_amount, charge.fine_amount,
                    charge.notes, charge.created_at, charge.updated_at, charge.voucher_url, charge.loan_id,
                    charge.interest_waived, charge.rules_config ?? null,
                ]
            );
        }
    }

    // Con el ledger (internal_transfers), el cargo-fuente nunca se toca durante la
    // liquidación -- así que deshacerla es mucho más simple que antes: no hay
    // allocations que restaurar ni cargos-fuente que revertir, solo los cargos-destino
    // (chargeChanges) y las filas de internal_transfers que se crearon.
    private async undoSettleSavings(client: PoolClient, snapshot: { transferIds: string[]; chargeChanges: any[] }) {
        // 1. Validar que nada haya cambiado desde la liquidación.
        for (const id of snapshot.transferIds) {
            const res = await client.query('SELECT 1 FROM internal_transfers WHERE id = $1 FOR UPDATE', [id]);
            if (res.rows.length === 0) {
                throw new ConflictException(`No se puede deshacer: parte del traspaso de esta liquidación ya no existe (fue deshecho por otra operación).`);
            }
        }
        for (const c of snapshot.chargeChanges) {
            const res = await client.query('SELECT paid_amount, status, fine_amount FROM charges WHERE id = $1 FOR UPDATE', [c.id]);
            if (res.rows.length === 0) {
                throw new ConflictException(`No se puede deshacer: la cuota ${c.id} ya no existe.`);
            }
            const current = res.rows[0];
            const matches = roundCents(parseFloat(current.paid_amount || 0)) === roundCents(c.paidAmountAfter)
                && current.status === c.statusAfter
                && roundCents(parseFloat(current.fine_amount || 0)) === roundCents(c.fineAmountAfter);
            if (!matches) {
                throw new ConflictException(`No se puede deshacer: la cuota ${c.id} cambió desde que se liquidó (ej. se registró un pago nuevo). No se modificó nada.`);
            }
        }

        // 2. Todo coincide: revertir. Borrar los traspasos y restaurar cada cargo-destino
        //    a su estado previo.
        if (snapshot.transferIds.length > 0) {
            await client.query('DELETE FROM internal_transfers WHERE id = ANY($1::uuid[])', [snapshot.transferIds]);
        }
        for (const c of snapshot.chargeChanges) {
            await client.query(
                `UPDATE charges SET paid_amount = $1, status = $2, fine_amount = $3, paid_at = $4, updated_at = NOW() WHERE id = $5`,
                [c.paidAmountBefore.toFixed(2), c.statusBefore, c.fineAmountBefore.toFixed(2), c.paidAtBefore, c.id]
            );
        }
    }
}
