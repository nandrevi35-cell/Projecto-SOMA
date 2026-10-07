import {
  Body,
  Controller,
  Headers,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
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
    if (
      !process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET ||
      secret !== process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET
    )
      throw new UnauthorizedException('Secreto de webhook inválido');
    await this.queue.recordProviderStatus(dto.messageId, dto.status);
    return { success: true };
  }
}
