import { Injectable } from '@nestjs/common';
import { NotificationQueueService } from '../notifications/notification-queue.service';

/** Authentication uses the same durable queue and global delivery limits. */
@Injectable()
export class MessageQueueService {
  constructor(private readonly queue: NotificationQueueService) {}
  enqueue(phone: string, text: string, extra: { sourceKey?: string } = {}) {
    return this.queue.enqueue(phone, text, async () => {}, {
      priority: 'high',
      delaySeconds: 10,
      ...(extra.sourceKey ? { sourceKey: extra.sourceKey } : {}),
    });
  }
  getQueueSize() {
    return this.queue.getQueueSize();
  }
}
