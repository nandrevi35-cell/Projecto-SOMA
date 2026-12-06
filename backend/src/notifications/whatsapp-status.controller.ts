import { Body, Controller, Headers, Post } from '@nestjs/common';
import { assertWebhookSecret } from '../common/webhook-secret';
import { IsIn, IsString, MaxLength } from 'class-validator';
import { Public } from '../common/decorators/public.decorator';
import { NotificationQueueService } from './notification-queue.service';

export class WhatsappStatusDto {
  @IsString() @MaxLength(200) messageId: string;
  @IsIn(['SERVER_ACK', 'DELIVERY_ACK', 'READ', 'PLAYED', 'ERROR', 'PENDING'])
  status: string;
}
@Controller('webhooks')
export class WhatsappStatusController {
  constructor(private readonly queue: NotificationQueueService) {}
  @Public()
  @Post('whatsapp-status')
  async receive(
    @Body() dto: WhatsappStatusDto,
    @Headers('x-webhook-secret') secret: string,
  ) {
    assertWebhookSecret(secret);
    await this.queue.recordProviderStatus(dto.messageId, dto.status);
    return { success: true };
  }
}
