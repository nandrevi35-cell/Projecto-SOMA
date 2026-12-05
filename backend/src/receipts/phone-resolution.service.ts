import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';

export interface DependentMatch {
    userId: string;
    firstName: string;
}

export interface PhoneMatch {
    userId: string;
    groupId: string;
    firstName: string;
    lastName: string;
    familyHeadId: string | null;
    // Otros miembros del mismo grupo cuyo family_head_id es este usuario -- sus cargos
    // podrían también estar cubiertos por este comprobante (decisión de asignación,
    // no de esta fase: acá solo se informa quién más podría estar involucrado).
    dependentUserIds: string[];
    // Solo vínculos family_head_id reales. Compartir teléfono no autoriza inferir
    // que el sobrante de un pago corresponde a esa otra persona.
    formalDependentUserIds: string[];
    // Igual que dependentUserIds pero con el nombre -- lo necesita quien quiera cruzar
    // el texto del comprobante (caption/mensaje posterior) contra los nombres de los
    // dependientes, ver dependent-mention.ts.
    dependents: DependentMatch[];
}

// Inverso de WhatsAppService.formatNumber: los números en users.telefono se guardan en
// formato local ecuatoriano (09XXXXXXXX, 10 dígitos), pero el remitente de un mensaje de
// WhatsApp llega en formato internacional (593XXXXXXXXX, vía el JID de Evolution API).
export function toLocalEcuadorPhone(rawPhone: string): string {
    let clean = (rawPhone || '').replace(/\D/g, '');
    if (clean.startsWith('593') && clean.length === 12) {
        clean = '0' + clean.substring(3);
    }
    return clean;
}

@Injectable()
export class PhoneResolutionService {
    constructor(private readonly db: DatabaseService) { }

    async findByPhone(rawPhone: string, groupSlug?: string): Promise<PhoneMatch[]> {
        const localPhone = toLocalEcuadorPhone(rawPhone);
        if (!localPhone) return [];

        const members = await this.db.query(
            // SOMA (socio ahorrador) no tiene teléfono: el de su responsable en ese grupo cuenta
            // como suyo, igual que una familia que comparte celular.
            `SELECT gm.group_id, gm.user_id, gm.family_head_id, u.first_name, u.second_name
             FROM group_members gm
             JOIN users u ON u.id = gm.user_id
             JOIN savings_groups g ON g.id = gm.group_id
             LEFT JOIN users head ON head.id = gm.family_head_id AND u.is_soma
             WHERE (u.telefono = $1 OR head.telefono = $1) AND ($2::text IS NULL OR g.slug = $2)`,
            [localPhone, groupSlug || null],
        );

        // Un mismo número de teléfono puede estar registrado en más de una cuenta
        // DENTRO del mismo grupo (ej. una familia comparte un solo celular) -- eso no
        // es ambigüedad real de identidad, así que se colapsan en un solo PhoneMatch,
        // con el resto tratado como dependientes candidatos (igual que ya se hace vía
        // family_head_id). La ambigüedad real (el mismo teléfono repetido en grupos
        // DISTINTOS) se deja tal cual, un PhoneMatch por grupo, para que el llamador
        // la siga tratando como ambigua.
        const rowsByGroup = new Map<string, any[]>();
        for (const row of members.rows) {
            const list = rowsByGroup.get(row.group_id) || [];
            list.push(row);
            rowsByGroup.set(row.group_id, list);
        }

        const matches: PhoneMatch[] = [];
        for (const rows of rowsByGroup.values()) {
            const sharedIds = new Set(rows.map(row => row.user_id));
            const identityRoots = rows.filter(row => !row.family_head_id || !sharedIds.has(row.family_head_id));
            if (identityRoots.length > 1) {
                // A common phone is not proof of one payer or a formal family link.
                for (const row of identityRoots) matches.push({ userId: row.user_id, groupId: row.group_id,
                    firstName: row.first_name, lastName: row.second_name, familyHeadId: row.family_head_id,
                    dependentUserIds: [], formalDependentUserIds: [], dependents: [] });
                continue;
            }

            // Primario: preferir a quien no depende de nadie más dentro de este mismo
            // conjunto (sin family_head_id, o cuya cabeza de familia no comparte este
            // teléfono); si ninguno o más de uno califica (ej. dos adultos sin
            // relación formal entre sí), orden determinístico por user_id para no
            // depender del orden de la consulta.
            const rowIds = new Set(rows.map((r) => r.user_id));
            const roots = rows.filter((r) => !r.family_head_id || !rowIds.has(r.family_head_id));
            const candidates = roots.length > 0 ? roots : rows;
            const primaryRow = [...candidates].sort((a, b) => a.user_id.localeCompare(b.user_id))[0];

            const groupOf = (primaryRow as { group_id: string }).group_id;
            const dependentsRes = await this.db.query(
                `SELECT gm.user_id, u.first_name
                 FROM group_members gm
                 JOIN users u ON u.id = gm.user_id
                 WHERE gm.group_id = $1 AND gm.family_head_id = $2`,
                [groupOf, primaryRow.user_id],
            );
            const dependents: DependentMatch[] = dependentsRes.rows.map((d: any) => ({ userId: d.user_id, firstName: d.first_name }));
            const formalDependentUserIds = dependents.map((d) => d.userId);

            // Cubre también al resto de personas que comparten este teléfono en el
            // mismo grupo pero que la consulta anterior no capturó (ej. no apuntan
            // formalmente al primario vía family_head_id).
            for (const row of rows) {
                if (row.user_id === primaryRow.user_id) continue;
                if (dependents.some((d) => d.userId === row.user_id)) continue;
                dependents.push({ userId: row.user_id, firstName: row.first_name });
            }

            // Caso inverso: quien escribe es EL DEPENDIENTE (ej. paga a nombre de su
            // jefe de familia, que tiene su propio teléfono/cuenta aparte -- si
            // compartieran teléfono ya estaría en `rows` y no llegaría acá). Antes solo
            // se buscaba hacia abajo (jefe -> dependientes); un mensaje como "pago para
            // Henrry" nunca se llegaba ni a leer, porque `dependents` quedaba vacío y
            // shadow-mode.service.ts salta directo la detección de menciones cuando
            // dependents.length === 0. Se agrega al jefe como candidato más (reusa el
            // mismo mecanismo de detección por nombre en dependent-mention.ts).
            if (primaryRow.family_head_id && !rowIds.has(primaryRow.family_head_id)
                && !dependents.some((d) => d.userId === primaryRow.family_head_id)) {
                // Solo si el jefe es socio de este grupo (el responsable de SOMA puede no serlo).
                const headRes = await this.db.query(
                    `SELECT u.first_name FROM group_members gm JOIN users u ON u.id = gm.user_id
                     WHERE gm.group_id = $1 AND gm.user_id = $2`,
                    [groupOf, primaryRow.family_head_id],
                );
                if (headRes.rows.length > 0) {
                    dependents.push({ userId: primaryRow.family_head_id, firstName: headRes.rows[0].first_name });
                }
            }

            // Parientes (family_relationships) y avales/avalados del mismo grupo: candidatos
            // SOLO por mención («pago de mi hija Ana») — no entran a formalDependentUserIds, así
            // que sin nombrarlos nunca se les asigna dinero (docs/familias-y-avales.md).
            const primaryId = (primaryRow as { user_id: string }).user_id;
            for (const extra of await this.relatedCandidates(groupOf, primaryId)) {
                if (extra.userId === primaryId || dependents.some((d) => d.userId === extra.userId)) continue;
                dependents.push(extra);
            }

            matches.push({
                userId: primaryRow.user_id,
                groupId: primaryRow.group_id,
                firstName: primaryRow.first_name,
                lastName: primaryRow.second_name,
                familyHeadId: primaryRow.family_head_id,
                dependentUserIds: dependents.map((d) => d.userId),
                formalDependentUserIds,
                dependents,
            });
        }

        return matches;
    }

    private async relatedCandidates(groupId: string, userId: string): Promise<DependentMatch[]> {
        try {
            const res = await this.db.query(
                `SELECT u.id AS user_id, u.first_name
                 FROM group_members gm
                 JOIN users u ON u.id = gm.user_id
                 WHERE gm.group_id = $1 AND gm.user_id <> $2 AND NOT u.is_soma AND (
                       gm.guarantor_id = $2
                    OR gm.user_id = (SELECT me.guarantor_id FROM group_members me WHERE me.group_id = $1 AND me.user_id = $2)
                    OR EXISTS (SELECT 1 FROM family_relationships fr
                               WHERE (fr.user_a = $2 AND fr.user_b = gm.user_id) OR (fr.user_b = $2 AND fr.user_a = gm.user_id)))
                 ORDER BY u.first_name`,
                [groupId, userId],
            );
            return ((res?.rows ?? []) as Array<{ user_id: string; first_name: string }>).map((row) => ({ userId: row.user_id, firstName: row.first_name }));
        } catch {
            // Antes de aplicar la migración de familias (o en pruebas sin esas tablas).
            return [];
        }
    }
}
