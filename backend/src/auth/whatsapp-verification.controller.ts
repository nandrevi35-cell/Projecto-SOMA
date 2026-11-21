import { Body, Controller, Headers, Post, UnauthorizedException } from '@nestjs/common';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Public } from '../common/decorators/public.decorator';
import { AuthService } from './auth.service';

export class WhatsappVerificationDto {
    @IsString()
    @Matches(/^\d{10}$/)
    cedula: string;

    // Número que envió el mensaje (puede venir como JID de WhatsApp o un "@lid" oculto).
    @IsOptional()
    @IsString()
    @MaxLength(80)
    phone?: string;
}

@Controller('webhooks')
export class WhatsappVerificationController {
    constructor(private readonly authService: AuthService) { }

    // Llamado por el workflow de n8n ("Verificación Humanizada SOMA") por la red interna de
    // Docker. Escribe en la base (marca el número como verificado), así que exige el mismo
    // secreto compartido que el webhook de comprobantes, no solo confiar en la red.
    @Public()
    @Post('whatsapp-verification')
    async verify(@Body() dto: WhatsappVerificationDto, @Headers('x-webhook-secret') secret: string) {
        const expected = process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET;
        if (!expected || secret !== expected) {
            throw new UnauthorizedException('Secreto de webhook inválido');
        }
        return this.authService.verifyWhatsappNumber(dto);
    }
}
