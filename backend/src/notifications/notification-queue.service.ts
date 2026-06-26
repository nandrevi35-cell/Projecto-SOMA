import { Injectable, Logger } from '@nestjs/common';
import { WhatsAppService } from '../whatsapp.service';

interface QueuedMessage {
    phone: string;
    text: string;
    onResult: (success: boolean, error?: string) => Promise<void> | void;
}

@Injectable()
export class NotificationQueueService {
    private readonly logger = new Logger(NotificationQueueService.name);
    private queue: QueuedMessage[] = [];
    private isProcessing = false;

    constructor(private whatsapp: WhatsAppService) { }

    /**
     * Encola un mensaje. Se procesan uno a la vez con un retraso ALEATORIO
     * entre cada uno (10-60s) para no saturar/parecer un bot ante WhatsApp.
     */
    enqueue(phone: string, text: string, onResult: QueuedMessage['onResult']) {
        this.queue.push({ phone, text, onResult });
        this.logger.log(`Notification queued for ${phone}. Queue size: ${this.queue.length}`);

        if (!this.isProcessing) {
            this.processQueue();
        }
    }

    private async processQueue() {
        if (this.queue.length === 0) {
            this.isProcessing = false;
            this.logger.log('Notification queue empty. Processing stopped.');
            return;
        }

        this.isProcessing = true;
        const message = this.queue.shift()!;

        const randomDelay = this.getRandomInt(10, 60);
        this.logger.log(`Processing notification for ${message.phone}. Waiting ${randomDelay}s before sending...`);
        await this.delay(randomDelay * 1000);

        try {
            const success = await this.whatsapp.sendText(message.phone, message.text);
            await message.onResult(success, success ? undefined : 'Evolution API rechazó el envío');
            this.logger.log(`Notification ${success ? 'sent' : 'failed'} for ${message.phone}. Remaining: ${this.queue.length}`);
        } catch (error) {
            await message.onResult(false, error instanceof Error ? error.message : String(error));
            this.logger.error(`Failed to send notification to ${message.phone}:`, error);
        }

        this.processQueue();
    }

    private delay(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    private getRandomInt(min: number, max: number): number {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    getQueueSize(): number {
        return this.queue.length;
    }
}
