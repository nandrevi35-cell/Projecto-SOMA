import { Injectable, Logger, Optional } from '@nestjs/common';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'crypto';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { CapitalBooksService } from '../capital/capital-books.service';
import { fromCents } from '../common/money';

export interface LedgerViolation {
  rule: string;
  id: string;
  detail: string;
}

// Reglas que el libro de pagos debe cumplir SIEMPRE. Se midieron contra producción el
// 2026-10-24 (877 cargos, 215 comprobantes, 19 cargos origen de traspasos): cero
// excepciones, así que cualquier fila que aparezca aquí es un bug real, no ruido.
// - paid_amount de un cargo = lo asignado por comprobantes + lo recibido por traspasos
//   internos (internal_transfers.amount ya incluye la multa); fine_amount, igual con las
//   multas. Ver applyVoucherWithClient y settleMemberSavings.
// - El estado coincide con la base pagada (paid_amount - fine_amount): `paid` la cubre,
//   `pending` no tiene dinero, `partial` está entre ambos; nunca se paga más que la base.
// - Un comprobante se reparte entero entre sus cargos, y siempre dentro de su grupo.
// - Un cargo de ahorro no traspasa más de lo que tiene pagado como base.
// - Bolsas de capital (grupos 2027+, docs/ahorro-extra.md): cada préstamo y actividad con costo
//   está financiado exactamente por su monto; un depósito de ahorro extra siempre está pagado;
//   no se entrega más de lo aprobado en un retiro. Las bolsas en negativo se calculan aparte
//   (LedgerIntegrityService.check), porque dependen del reparto con mayor resto.
// - Pago de gestión (docs/pago-de-gestion.md): cada liquidación suma exactamente sus cargos de
//   gestión del mismo grupo y socio, tiene su ingreso personal vigente por el mismo monto (o
//   está revertida entera), y lo tomado del ahorro y aún no devuelto no supera ese ahorro.
// Tolerancia de 1 centavo por el redondeo de roundCents.
export const LEDGER_INTEGRITY_SQL = `
WITH va AS (SELECT charge_id, SUM(amount) a, SUM(COALESCE(fine_amount,0)) f FROM voucher_allocations GROUP BY 1),
it_in AS (SELECT to_charge_id id, SUM(amount) a, SUM(COALESCE(fine_amount,0)) f FROM internal_transfers GROUP BY 1),
it_out AS (SELECT from_charge_id id, SUM(amount) a FROM internal_transfers GROUP BY 1),
c AS (
  SELECT ch.id, ch.group_id, ch.user_id, ch.type, ch.status, ch.amount, COALESCE(ch.paid_amount,0) p, COALESCE(ch.fine_amount,0) fa,
         COALESCE(va.a,0) + COALESCE(it_in.a,0) expected_p, COALESCE(va.f,0) + COALESCE(it_in.f,0) expected_fa,
         COALESCE(it_out.a,0) given
  FROM charges ch
  LEFT JOIN va ON va.charge_id = ch.id
  LEFT JOIN it_in ON it_in.id = ch.id
  LEFT JOIN it_out ON it_out.id = ch.id
)
SELECT 'pagado_distinto_de_asignado' AS rule, id::text, format('paid_amount %s, asignado %s', p, expected_p) AS detail
  FROM c WHERE abs(p - expected_p) > 0.01
UNION ALL SELECT 'multa_distinta_de_asignada', id::text, format('fine_amount %s, asignado %s', fa, expected_fa)
  FROM c WHERE abs(fa - expected_fa) > 0.01
UNION ALL SELECT 'pagado_sin_cubrir_base', id::text, format('base pagada %s de %s', p - fa, amount)
  FROM c WHERE status = 'paid' AND (p - fa) < amount - 0.01
UNION ALL SELECT 'pendiente_con_dinero', id::text, format('paid_amount %s', p)
  FROM c WHERE status = 'pending' AND p > 0.01
UNION ALL SELECT 'parcial_incoherente', id::text, format('base pagada %s de %s', p - fa, amount)
  FROM c WHERE status = 'partial' AND (p <= 0.009 OR (p - fa) >= amount - 0.001)
UNION ALL SELECT 'base_sobrepagada', id::text, format('base pagada %s de %s', p - fa, amount)
  FROM c WHERE (p - fa) > amount + 0.01
UNION ALL SELECT 'traspaso_mayor_que_ahorro', id::text, format('traspasado %s, base pagada %s', given, p - fa)
  FROM c WHERE given > 0 AND given > (p - fa) + 0.01
UNION ALL SELECT 'comprobante_mal_repartido', v.id::text, format('monto %s, asignado %s', v.amount, COALESCE(s.a,0))
  FROM vouchers v LEFT JOIN (SELECT voucher_id, SUM(amount) a FROM voucher_allocations GROUP BY 1) s ON s.voucher_id = v.id
  WHERE abs(v.amount - COALESCE(s.a,0)) > 0.01
UNION ALL SELECT 'asignacion_entre_grupos', va.id::text, format('comprobante %s, cargo %s', va.voucher_id, va.charge_id)
  FROM voucher_allocations va JOIN charges ch ON ch.id = va.charge_id JOIN vouchers v ON v.id = va.voucher_id
  WHERE v.group_id IS NOT NULL AND ch.group_id <> v.group_id
UNION ALL SELECT 'ahorro_extra_pendiente', id::text, format('estado %s, base pagada %s de %s', status, p - fa, amount)
  FROM c WHERE type = 'extra_savings' AND status <> 'paid'
UNION ALL SELECT 'financiamiento_distinto_de_prestamo', l.id::text, format('financiado %s, prestado %s', COALESCE(f.a,0), l.amount)
  FROM loans l
  JOIN savings_groups g ON g.id = l.group_id
  LEFT JOIN (SELECT loan_id, SUM(amount) a FROM capital_fundings WHERE loan_id IS NOT NULL GROUP BY 1) f ON f.loan_id = l.id
  WHERE (g.capital_books OR f.loan_id IS NOT NULL) AND abs(COALESCE(f.a,0) - l.amount) > 0.01
UNION ALL SELECT 'financiamiento_distinto_de_inversion', ea.id::text, format('financiado %s, costo %s', COALESCE(f.a,0), COALESCE(ea.investment_cost,0))
  FROM extra_activities ea
  JOIN savings_groups g ON g.id = ea.group_id
  LEFT JOIN (SELECT activity_id, SUM(amount) a FROM capital_fundings WHERE activity_id IS NOT NULL GROUP BY 1) f ON f.activity_id = ea.id
  WHERE (g.capital_books OR f.activity_id IS NOT NULL)
    AND abs(COALESCE(f.a,0) - COALESCE(ea.investment_cost,0)) > 0.01
UNION ALL SELECT 'retiro_entregado_mayor_que_aprobado', w.id::text, format('entregado %s, aprobado %s', d.a, COALESCE(w.approved_amount,0))
  FROM extra_savings_withdrawals w
  JOIN (SELECT withdrawal_id, SUM(amount) a FROM extra_savings_withdrawal_deliveries GROUP BY 1) d ON d.withdrawal_id = w.id
  WHERE d.a > COALESCE(w.approved_amount,0) + 0.01
UNION ALL SELECT 'liquidacion_gestion_descuadrada', p.id::text, format('total %s, cargos %s', p.total, COALESCE(s.a,0))
  FROM admin_fee_payouts p
  LEFT JOIN (SELECT payout_id, SUM(amount) a FROM admin_fee_payout_items GROUP BY 1) s ON s.payout_id = p.id
  WHERE abs(p.total - COALESCE(s.a,0)) > 0.01
UNION ALL SELECT 'liquidacion_gestion_sin_ingreso', p.id::text, format('ingreso personal %s', COALESCE(t.amount::text, 'ninguno'))
  FROM admin_fee_payouts p LEFT JOIN personal_transactions t ON t.id = p.personal_transaction_id
  WHERE p.reversed_at IS NULL
    AND (t.id IS NULL OR t.voided_at IS NOT NULL OR t.kind <> 'income' OR t.user_id <> p.recipient_user_id OR abs(t.amount - p.total) > 0.01)
UNION ALL SELECT 'liquidacion_gestion_reversion_incompleta', i.id::text, format('cargo %s', i.charge_id)
  FROM admin_fee_payout_items i JOIN admin_fee_payouts p ON p.id = i.payout_id
  WHERE (p.reversed_at IS NULL) <> (i.reversed_at IS NULL)
UNION ALL SELECT 'liquidacion_gestion_cargo_invalido', i.id::text, format('cargo %s de tipo %s', i.charge_id, ch.type)
  FROM admin_fee_payout_items i JOIN charges ch ON ch.id = i.charge_id
  WHERE ch.type <> 'adminFee' OR ch.group_id <> i.group_id OR ch.user_id <> i.user_id
UNION ALL SELECT 'anticipo_gestion_mayor_que_ahorro', a.user_id::text || ':' || a.t, format('anticipo %s, ahorro %s', a.taken, COALESCE(sv.net,0))
  FROM (SELECT group_id, user_id, 'fee' t, SUM(fee_out) taken FROM admin_fee_advances GROUP BY 1, 2
        UNION ALL SELECT group_id, user_id, 'agasajo', SUM(agasajo_out) FROM admin_fee_advances GROUP BY 1, 2) a
  LEFT JOIN (SELECT group_id, user_id, type, SUM(p - fa - given) net FROM c WHERE type IN ('fee', 'agasajo') GROUP BY 1, 2, 3) sv
    ON sv.group_id = a.group_id AND sv.user_id = a.user_id AND sv.type = a.t
  WHERE a.taken > COALESCE(sv.net,0) + 0.01
ORDER BY 1, 2
LIMIT 200`;

@Injectable()
export class LedgerIntegrityService {
  private readonly logger = new Logger(LedgerIntegrityService.name);

  private readonly capital: CapitalBooksService;

  constructor(
    private readonly db: DatabaseService,
    private readonly queue: NotificationQueueService,
    @Optional() capital?: CapitalBooksService,
    @Optional() private readonly adminChannel?: AdminChannelService,
  ) {
    this.capital = capital ?? new CapitalBooksService(db);
  }

  async check(): Promise<{ ok: boolean; violations: LedgerViolation[] }> {
    const result = await this.db.query(LEDGER_INTEGRITY_SQL);
    const violations = [...(result.rows as LedgerViolation[]), ...(await this.negativeCapitalBuckets())];
    return { ok: violations.length === 0, violations };
  }

  // Una bolsa con saldo libre negativo significa que se borró dinero (un pago de cuota, un
  // depósito) que ya estaba prestado: el préstamo quedó financiado con dinero que no existe.
  async negativeCapitalBuckets(): Promise<LedgerViolation[]> {
    const negatives = await this.capital.listNegativeBuckets();
    return negatives.map((n) => ({
      rule: 'bolsa_negativa',
      id: `${n.groupId}:${n.userId}:${n.bucket}`,
      detail: `libre ${fromCents(n.free).toFixed(2)}`,
    }));
  }

  // 02:30 Ecuador, antes del respaldo de las 03:00. Reloj real, nunca TimeService.
  @Cron('30 2 * * *', { name: 'ledger-integrity-check', timeZone: 'America/Guayaquil' })
  async runNightly(): Promise<void> {
    try {
      const { ok, violations } = await this.check();
      if (ok) {
        this.logger.log('Integridad del libro de pagos: OK');
        return;
      }
      this.logger.error(`Integridad del libro de pagos: ${violations.length} inconsistencias`, JSON.stringify(violations.slice(0, 20)));
      await this.alert(violations);
    } catch (cause) {
      this.logger.error('No se pudo verificar la integridad del libro de pagos', cause);
    }
  }

  private async alert(violations: LedgerViolation[]): Promise<void> {
    const phone = await adminTarget(this.adminChannel);
    if (!phone) return;
    const byRule = new Map<string, number>();
    for (const v of violations) byRule.set(v.rule, (byRule.get(v.rule) || 0) + 1);
    const summary = [...byRule].map(([rule, n]) => `- ${rule.replace(/_/g, ' ')}: ${n}`).join('\n');
    const text =
      `*SOMA · Revisión de cuentas*\nLa verificación nocturna encontró ${violations.length} inconsistencia(s) en pagos:\n${summary}\n` +
      'No se corrigió nada automáticamente. Revisa antes de registrar más pagos en esos cargos (detalle en el log del backend).';
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    const fingerprint = createHash('sha256').update(JSON.stringify(violations)).digest('hex');
    // Mismo patrón que OperationalMonitorService: notification_logs primero (receipt_key
    // único = un solo aviso por día y por conjunto de inconsistencias), luego la cola.
    const log = await this.db.query(
      `INSERT INTO notification_logs(phone,category,subtype,message,status,receipt_key)
       VALUES ($1,'custom','ledger_integrity',$2,'queued',$3)
       ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
      [phone, text, `integrity:${day}:${fingerprint}`],
    );
    if (log.rows.length)
      await this.queue.enqueue(phone, text, async () => {}, {
        priority: 'high',
        logIds: [(log.rows[0] as { id: string }).id],
      });
  }
}
