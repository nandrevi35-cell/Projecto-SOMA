import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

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

    // Mensaje enviado desde el propio número de SOMA. n8n solo deja pasar estos cuando son el
    // código de un grupo (vincular un grupo de WhatsApp); el resto se descarta allá.
    @IsOptional()
    @IsBoolean()
    fromMe?: boolean;
}
