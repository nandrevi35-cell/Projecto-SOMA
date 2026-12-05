import { IsMimeType, IsNotEmpty, IsOptional, IsString } from 'class-validator';

// Payload esperado del nodo de n8n que reenvía un mensaje de WhatsApp con imagen.
// n8n ya resuelve y descifra el adjunto vía Evolution API antes de llamar acá
// (Evolution guarda la URL cifrada + mediaKey, no los bytes -- ver investigación
// de la Fase 1), así que este endpoint recibe la imagen ya en base64.
export class WhatsappReceiptWebhookDto {
    @IsString()
    @IsNotEmpty()
    messageId: string;

    @IsString()
    @IsNotEmpty()
    phone: string;

    @IsString()
    @IsNotEmpty()
    imageBase64: string;

    @IsMimeType()
    mimetype: string;

    @IsOptional()
    @IsString()
    caption?: string;

    // Chat de WhatsApp de donde vino (remoteJid): termina en @g.us si llegó por un grupo.
    @IsOptional()
    @IsString()
    chatJid?: string;
}
