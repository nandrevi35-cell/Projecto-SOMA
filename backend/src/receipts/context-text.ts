import { DatabaseService } from '../database.service';

// Misma ventana que ReceiptsTextWebhookService -- debe ser la MISMA constante en
// ambos lados: acá se busca "hacia atrás" desde el intake, allá se busca "hacia
// adelante" desde el mensaje de texto, para el mismo par (intake, mensaje) matchear
// en cualquiera de los dos sentidos en que haya llegado primero.
const CORRELATION_WINDOW_MINUTES = 20;

// Junta el caption de la imagen (mismo mensaje de WhatsApp) con cualquier mensaje de
// texto suelto del mismo teléfono recibido cerca en el tiempo (antes o después) --
// todo lo que el socio pudo haber escrito para aclarar de quién es cada parte de un
// pago. Se usa tanto en el flujo automático (ShadowModeService) como en el
// reprocesamiento manual/disparado (ReceiptReviewService.retryAutoApply), para que
// ambos vean exactamente el mismo texto combinado.
export async function getContextText(
    db: DatabaseService,
    phone: string,
    intakeReceivedAt: string | Date,
    caption: string | null | undefined,
): Promise<string> {
    const followUpsRes = await db.query(
        `SELECT text FROM whatsapp_text_messages
         WHERE phone = $1
           AND received_at BETWEEN $2::timestamp - ($3 || ' minutes')::interval
                                AND $2::timestamp + ($3 || ' minutes')::interval
         ORDER BY received_at ASC`,
        [phone, intakeReceivedAt, String(CORRELATION_WINDOW_MINUTES)],
    );

    const parts = [caption, ...followUpsRes.rows.map((r: any) => r.text)].filter((t): t is string => !!t);
    return parts.join('\n');
}
