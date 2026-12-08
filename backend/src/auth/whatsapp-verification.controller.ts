import { Body, Controller, Headers, Optional, Post } from '@nestjs/common';
import { assertWebhookSecret } from '../common/webhook-secret';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Public } from '../common/decorators/public.decorator';
import { AuthService } from './auth.service';
import { WhatsAppService } from '../whatsapp.service';

export class WhatsappVerificationDto {
    @IsString()
    @Matches(/^\d{10}$/)
    cedula: string;

    // Número que envió el mensaje (puede venir como JID de WhatsApp o un "@lid" oculto).
    @IsOptional()
    @IsString()
    @MaxLength(80)
    phone?: string;

    // Id del mensaje y chat de origen: con ellos SOMA le pone «visto» al mensaje que responde.
    // Opcionales: un flujo de n8n sin el parche que los agrega sigue funcionando igual.
    @IsOptional()
    @IsString()
    @MaxLength(120)
    messageId?: string;

    @IsOptional()
    @IsString()
    @MaxLength(120)
    chatJid?: string;
}

@Controller('webhooks')
export class WhatsappVerificationController {
    constructor(
        private readonly authService: AuthService,
        @Optional() private readonly whatsapp?: WhatsAppService,
    ) { }

    // Llamado por el workflow de n8n ("Verificación Humanizada SOMA") por la red interna de
    // Docker. Escribe en la base (marca el número como verificado), así que exige el mismo
    // secreto compartido que el webhook de comprobantes, no solo confiar en la red.
    @Public()
    @Post('whatsapp-verification')
    async verify(@Body() dto: WhatsappVerificationDto, @Headers('x-webhook-secret') secret: string) {
        assertWebhookSecret(secret);
        const reply = await this.authService.verifyWhatsappNumber({ cedula: dto.cedula, phone: dto.phone });
        // SOMA le responde siempre (verificado, ya verificado, no encontrado o número distinto):
        // el mensaje queda con visto, como cuando lo lee una persona.
        void this.whatsapp?.markAsRead(dto.chatJid, dto.messageId);
        return reply;
    }
}
