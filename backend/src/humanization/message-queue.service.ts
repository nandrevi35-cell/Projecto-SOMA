import { Injectable, Logger } from '@nestjs/common';
import { WhatsAppService } from '../whatsapp.service';

interface QueuedMessage {
    phone: string;
    text: string;
}

@Injectable()
export class MessageQueueService {
    private readonly logger = new Logger(MessageQueueService.name);
    private queue: QueuedMessage[] = [];
    private isProcessing = false;

    constructor(private whatsapp: WhatsAppService) { }

    /**
     * Add a message to the queue. Messages are processed one at a time
     * with RANDOM delays between each (10-60 seconds).
     */
    enqueue(phone: string, text: string) {
        this.queue.push({ phone, text });
        this.logger.log(`Message queued for ${phone}. Queue size: ${this.queue.length}`);

        if (!this.isProcessing) {
            this.processQueue();
        }
    }

    private async processQueue() {
        if (this.queue.length === 0) {
            this.isProcessing = false;
            this.logger.log('Queue empty. Processing stopped.');
            return;
        }

        this.isProcessing = true;
        const message = this.queue.shift()!;

        // Random delay between 10 and 60 seconds for THIS message
        const randomDelay = this.getRandomInt(10, 60);

        this.logger.log(`Processing message for ${message.phone}. Waiting ${randomDelay}s before sending...`);

        // Wait the random delay
        await this.delay(randomDelay * 1000);

        // Send the message
        try {
            await this.whatsapp.sendText(message.phone, message.text);
            this.logger.log(`Message sent to ${message.phone}. Remaining in queue: ${this.queue.length}`);
        } catch (error) {
            this.logger.error(`Failed to send message to ${message.phone}:`, error);
        }

        // Process next message (with its own random delay)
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
