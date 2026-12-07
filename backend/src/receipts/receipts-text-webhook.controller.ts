import { Body, Controller, Headers, Post } from '@nestjs/common';
import { assertWebhookSecret } from '../common/webhook-secret';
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
        assertWebhookSecret(secret);

        return this.receiptsTextWebhookService.ingest(dto);
    }
}
