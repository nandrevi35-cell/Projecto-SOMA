import { Body, Controller, Headers, Post, UnauthorizedException } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { WhatsappTextWebhookDto } from './dto/whatsapp-text-webhook.dto';
import { ReceiptsTextWebhookService } from './receipts-text-webhook.service';

@Controller('webhooks')
export class ReceiptsTextWebhookController {
    constructor(private readonly receiptsTextWebhookService: ReceiptsTextWebhookService) { }

    // Mismo patrón y mismo secreto que ReceiptsWebhookController (rama hermana en el
    // workflow de n8n) -- un solo valor que gestionar en n8n en vez de dos.
    @Public()
    @Post('whatsapp-text')
    async receiveWhatsappText(
        @Body() dto: WhatsappTextWebhookDto,
        @Headers('x-webhook-secret') secret: string,
    ) {
        const expected = process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET;
        if (!expected || secret !== expected) {
            throw new UnauthorizedException('Secreto de webhook inválido');
        }

        return this.receiptsTextWebhookService.ingest(dto);
    }
}
