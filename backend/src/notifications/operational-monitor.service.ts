import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'crypto';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from './notification-queue.service';
import { AdminChannelService, adminTarget } from './admin-channel.service';
import { ecDate, money } from '../messaging/message-catalog';
import { fullNameSql } from '../common/member-name';

// Un comprobante procesado pero sin resolver (sin voucher y sin descartar) más viejo que
// esto ya no es "en curso": el admin lo olvidó en Revisar Pagos.
export const STALE_RECEIPT_DAYS = 3;

const ecuadorDay = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guayaquil',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

/** Lunes (YYYY-MM-DD, hora Ecuador) de la semana de `date`: clave del aviso semanal. */
export function ecuadorWeekStart(date: Date): string {
  const [y, m, d] = ecuadorDay(date).split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

interface StaleReceipt {
  id: string;
  received_at: string | Date;
  amount: string | number | null;
}

export function buildStaleReceiptsText(rows: StaleReceipt[]): string {
  const oldest = rows.reduce(
    (min, r) => (new Date(r.received_at) < min ? new Date(r.received_at) : min),
    new Date(rows[0].received_at),
  );
  const amounts = rows.map((r) => Number(r.amount)).filter((n) => Number.isFinite(n) && n > 0);
  const total = amounts.reduce((s, n) => s + n, 0);
  const lines = [
    '*SOMA · Comprobantes sin resolver*',
    `Hay ${rows.length} comprobante${rows.length === 1 ? '' : 's'} de WhatsApp procesado${rows.length === 1 ? '' : 's'} hace más de ${STALE_RECEIPT_DAYS} días que nadie registró ni descartó.`,
    `El más antiguo es del ${ecDate(oldest)}.`,
  ];
  if (amounts.length) lines.push(`Montos leídos: ${money(total)} en total.`);
  lines.push('Revísalos en *Revisar Pagos*: regístralos si son pagos reales o descártalos si no.');
  return lines.join('\n');
}

// Conteos por tipo en vez de una lista de UUIDs: desde el celular un identificador
// interno no le dice nada al admin.
export function buildOperationalAlertText(rows: Array<{ kind: string; detail?: string | null }>): string {
  const count = (kind: string) => rows.filter((r) => r.kind === kind).length;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  // detail de 'programación': "estado|grupo|mensajes" (ver la consulta del monitor).
  const runs = rows.filter((r) => r.kind === 'programación').map((r) => {
    const [state, group, queued] = String(r.detail ?? '').split('|');
    return { state, group: group || 'un grupo', queued: Number(queued) || 0 };
  });
  const runLine = (run: { state: string; group: string; queued: number }) => run.state === 'simulated'
    ? `• Los avisos automáticos de hoy de «${run.group}» están en modo simulación: ${plural(run.queued, 'mensaje no salió', 'mensajes no salieron')}. Si ya debían enviarse, quita la simulación en Notificaciones`
    : `• Los avisos automáticos de hoy de «${run.group}» fallaron y no se enviaron`;
  const lines = [
    count('comprobante') && `• ${plural(count('comprobante'), 'comprobante lleva', 'comprobantes llevan')} más de 10 minutos sin procesarse`,
    count('confirmación') && `• ${plural(count('confirmación'), 'confirmación de pago no se pudo', 'confirmaciones de pago no se pudieron')} enviar al socio`,
    count('mensaje') && `• ${plural(count('mensaje'), 'mensaje de WhatsApp no se pudo', 'mensajes de WhatsApp no se pudieron')} entregar después de 5 intentos`,
    ...(runs.length ? runs.map(runLine) : []),
  ].filter(Boolean);
  return [
    '*SOMA · Atención operativa*',
    'Hay pendientes que necesitan revisión:',
    lines.join('\n'),
    'Revísalos en el panel (Revisar Pagos y Notificaciones) antes de volver a registrar pagos o reenviar mensajes.',
  ].join('\n\n');
}

// Una cuenta registrada que sigue sin verificar su WhatsApp después de esto merece un aviso:
// el camino normal tarda segundos y el respaldo (WhatsappVerificationRecoveryService) revisa
// cada 2 minutos. Más viejas que UNVERIFIED_MAX_HOURS ya no avisan (cuentas abandonadas).
export const UNVERIFIED_ALERT_MINUTES = 10;
export const UNVERIFIED_MAX_HOURS = 72;

const ecTime = (value: Date | string) =>
  new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));

export interface UnverifiedRegistration {
  id: string;
  full_name: string | null;
  telefono: string | null;
  created_at: string | Date;
}

export function buildUnverifiedRegistrationText(user: UnverifiedRegistration): string {
  return [
    '*SOMA · Registro sin verificar*',
    `${user.full_name || 'Una persona'} se registró el ${ecDate(user.created_at)} a las ${ecTime(user.created_at)} y su WhatsApp sigue sin verificar, así que todavía no puede entrar.`,
    `Número registrado: ${user.telefono || 'sin número'}.`,
    'Lo más probable es que su mensaje «Mi cédula es…» haya llegado al celular de SOMA pero no al servidor (WhatsApp a veces no lo entrega a los dispositivos vinculados).',
    'Abre ese chat en el celular de SOMA: si el mensaje vino de ese número, verifícalo en *Usuarios* con el botón «Verificar WhatsApp». Si no hay mensaje, la persona todavía no lo envió.',
  ].join('\n');
}

@Injectable()
export class OperationalMonitorService {
  private readonly logger = new Logger(OperationalMonitorService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly queue: NotificationQueueService,
    @Optional() private readonly adminChannel?: AdminChannelService,
  ) {}
  @Cron('*/10 * * * *', { name: 'receipt-message-operational-alerts' })
  async monitor(): Promise<void> {
    try {
      const result = await this.db
        .query(`SELECT 'comprobante' AS kind,id::text AS id,NULL::text AS detail FROM whatsapp_receipt_intakes
        WHERE processed_at IS NULL AND voucher_id IS NULL AND dismissed_at IS NULL AND received_at<NOW()-INTERVAL '10 minutes'
        UNION ALL SELECT 'confirmación',voucher_id::text,NULL FROM receipt_notification_outbox WHERE completed_at IS NULL AND attempts>=5
        UNION ALL SELECT 'mensaje',id::text,phone FROM notification_deliveries WHERE state='review'
        -- Una simulación solo es problema si dejó mensajes sin salir (queued = los que habría
        -- enviado). Un grupo recién creado, sin cobros, con avisos en simulación no alerta.
        UNION ALL SELECT 'programación',r.group_id::text || ':' || r.run_day::text,
            r.state || '|' || COALESCE(g.name,'') || '|' || r.queued::text
          FROM notification_automation_runs r LEFT JOIN savings_groups g ON g.id = r.group_id
          WHERE r.run_day=(NOW() AT TIME ZONE 'America/Guayaquil')::date
            AND (r.state='failed' OR (r.state='simulated' AND r.queued>0))
        ORDER BY kind,id LIMIT 50`);
      if (!result.rows.length) return;
      const rows = result.rows as Array<{ kind: string; id: string; detail: string | null }>;
      // Si lo que no sale son avisos al canal de administración, avisar por ese mismo canal
      // no serviría: este aviso va al privado (docs/canal-de-administracion.md).
      const channel = this.adminChannel ? await this.adminChannel.config() : null;
      const channelFailing = !!channel?.jid && rows.some((r) => r.kind === 'mensaje' && r.detail === channel.jid);
      const text = buildOperationalAlertText(rows) +
        (channelFailing ? '\n\nLos avisos al *canal de administración* no están saliendo: revisa que el número de SOMA siga en ese grupo de WhatsApp.' : '');
      await this.alertAdmin(text, `monitor:${ecuadorDay(new Date())}`, rows, channelFailing);
    } catch (cause) {
      this.logger.error('No se pudo supervisar comprobantes y avisos', cause);
    }
  }

  // El monitor de arriba solo ve comprobantes SIN PROCESAR. Uno ya procesado que quedó sin
  // resolver (no se aplicó solo y el admin no lo registró ni lo descartó) nunca alertaba:
  // en la auditoría de 2026-10-27 había 7 así, de agosto y septiembre. Corre a diario (un
  // redeploy a las 08:30 no hace perder la semana) pero avisa una vez por semana por cada
  // conjunto distinto de comprobantes.
  @Cron('30 8 * * *', { name: 'stale-receipts-weekly-alert', timeZone: 'America/Guayaquil' })
  async staleReceipts(): Promise<void> {
    try {
      const result = await this.db.query(
        `SELECT i.id::text AS id, i.received_at, d.parsed_amount AS amount
         FROM whatsapp_receipt_intakes i
         LEFT JOIN shadow_voucher_decisions d ON d.intake_id = i.id
         WHERE i.processed_at IS NOT NULL AND i.voucher_id IS NULL AND i.dismissed_at IS NULL
           AND i.received_at < NOW() - make_interval(days => $1)
           -- Mismo criterio que Revisar Pagos (receipt-review.service.ts): un comprobante
           -- cuyo N° de transacción ya está en un voucher no está pendiente, aunque no esté
           -- ligado (p. ej. la foto enviada dos veces y registrada desde la otra copia).
           AND NOT (d.parsed_transaction_id IS NOT NULL AND EXISTS (
               SELECT 1 FROM vouchers v
               WHERE v.transaction_id = d.parsed_transaction_id
                 AND COALESCE(v.bank_name, '') = COALESCE(d.parsed_bank_name, '')
           ))
         ORDER BY i.received_at
         LIMIT 200`,
        [STALE_RECEIPT_DAYS],
      );
      const rows = result.rows as StaleReceipt[];
      if (!rows.length) return;
      await this.alertAdmin(
        buildStaleReceiptsText(rows),
        `monitor-stale:${ecuadorWeekStart(new Date())}`,
        rows.map((r) => r.id),
      );
    } catch (cause) {
      this.logger.error('No se pudo revisar comprobantes sin resolver', cause);
    }
  }

  // Un aviso por cuenta (clave por usuario): si sigue sin verificar no se repite.
  @Cron('*/10 * * * *', { name: 'unverified-registrations-alert' })
  async unverifiedRegistrations(): Promise<void> {
    try {
      const result = await this.db.query(
        `SELECT u.id::text AS id, ${fullNameSql('u')} AS full_name, u.telefono, u.created_at
           FROM users u
          WHERE u.whatsapp_verified = false AND COALESCE(u.is_soma, false) = false
            AND u.created_at < NOW() - make_interval(mins => $1)
            AND u.created_at > NOW() - make_interval(hours => $2)
          ORDER BY u.created_at
          LIMIT 20`,
        [UNVERIFIED_ALERT_MINUTES, UNVERIFIED_MAX_HOURS],
      );
      for (const user of result.rows as UnverifiedRegistration[]) {
        await this.alertAdmin(buildUnverifiedRegistrationText(user), `unverified-registration:${user.id}`, user.id);
      }
    } catch (cause) {
      this.logger.error('No se pudo revisar registros sin verificar', cause);
    }
  }

  // Un aviso por clave + contenido: receipt_key es UNIQUE, así que el mismo conjunto no se
  // repite dentro del periodo de la clave, pero uno distinto sí avisa.
  private async alertAdmin(text: string, periodKey: string, content: unknown, privateOnly = false): Promise<void> {
    const target = privateOnly ? (process.env.ADMIN_WHATSAPP_PHONE || '').trim() || null : await adminTarget(this.adminChannel);
    if (!target) return;
    const fingerprint = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    const log = await this.db.query(
      `INSERT INTO notification_logs(phone,category,subtype,message,status,receipt_key)
      VALUES ($1,'custom','operational_alert',$2,'queued',$3)
      ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
      [target, text, `${periodKey}:${fingerprint}`],
    );
    if (log.rows.length)
      await this.queue.enqueue(
        target,
        text,
        async () => {},
        { priority: 'high', logIds: [(log.rows[0] as { id: string }).id] },
      );
  }
}
