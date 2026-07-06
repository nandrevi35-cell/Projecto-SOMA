import { Body, Controller, Headers, Post, UnauthorizedException } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { WhatsappReceiptWebhookDto } from './dto/whatsapp-receipt-webhook.dto';
import { ReceiptsWebhookService } from './receipts-webhook.service';

@Controller('webhooks')
export class ReceiptsWebhookController {
    constructor(private readonly receiptsWebhookService: ReceiptsWebhookService) { }

    // Llamado por el nodo de n8n que reenvía comprobantes de WhatsApp (red interna de
    // Docker, sin JWT propio -- mismo patrón que humanization). Protegido con un
    // secreto compartido en vez de únicamente confiar en la red interna, porque a
    // diferencia de humanization esto escribe en disco y en la base de datos.
    @Public()
    @Post('whatsapp-receipt')
    async receiveWhatsappReceipt(
        @Body() dto: WhatsappReceiptWebhookDto,
        @Headers('x-webhook-secret') secret: string,
    ) {
        const expected = process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET;
        if (!expected || secret !== expected) {
            throw new UnauthorizedException('Secreto de webhook inválido');
        }

        return this.receiptsWebhookService.ingest(dto);
    }
}
