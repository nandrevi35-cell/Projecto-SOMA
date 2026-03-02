import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class WhatsAppService {
    private readonly logger = new Logger(WhatsAppService.name);
    // Defaults based on common user setup, override with .env
    private readonly apiUrl = process.env.EVOLUTION_API_URL || 'http://localhost:8080'; // Port 8080 is standard in user's docker-compose
    private readonly apiKey = process.env.EVOLUTION_API_KEY || '***ELIMINADO***'; // Matched from user's n8n workflow
    private readonly instanceName = process.env.EVOLUTION_INSTANCE_NAME || 'SOMA';

    async sendText(number: string, text: string): Promise<boolean> {
        // Format number: ensure it contains only digits
        let cleanNumber = number.replace(/\D/g, '');

        // Auto-format Ecuador Cell Phones: 09XXXXXXXX -> 5939XXXXXXXX
        if (cleanNumber.startsWith('09') && cleanNumber.length === 10) {
            cleanNumber = '593' + cleanNumber.substring(1);
        }

        if (!cleanNumber) return false;

        this.logger.log(`Sending WhatsApp to ${cleanNumber}...`);

        try {
            // Using global fetch (Node 18+)
            const response = await fetch(`${this.apiUrl}/message/sendText/${this.instanceName}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'apikey': this.apiKey
                },
                body: JSON.stringify({
                    number: cleanNumber,
                    text: text
                })
            });

            if (!response.ok) {
                const errorText = await response.text();
                this.logger.error(`Evolution API Error: ${response.status} - ${errorText}`);
                return false;
            }

            const data = await response.json();
            this.logger.log(`WhatsApp Sent Successfully: ${JSON.stringify(data)}`);
            return true;
        } catch (error) {
            this.logger.error(`Failed to send WhatsApp: ${error}`);
            return false;
        }
    }
}
