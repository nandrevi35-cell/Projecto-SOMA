import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

// Payload esperado del nodo de n8n que reenvía un mensaje de WhatsApp de puro texto
// (sin imagen) -- rama nueva y paralela a la que ya reenvía comprobantes, ver
// WhatsappReceiptWebhookDto. n8n ya descarta acá el caso "Mi cédula es..." (lo cubre
// el flujo de verificación existente), así que todo lo que llega a este endpoint es
// candidato a ser una aclaración sobre un pago.
export class WhatsappTextWebhookDto {
    @IsString()
    @IsNotEmpty()
    messageId: string;

    @IsString()
    @IsNotEmpty()
    phone: string;

    @IsString()
    @IsNotEmpty()
    text: string;

    // Chat de WhatsApp de donde vino (remoteJid): termina en @g.us si llegó por un grupo.
    @IsOptional()
    @IsString()
    chatJid?: string;
}
