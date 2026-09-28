import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class WhatsAppService {
    private readonly logger = new Logger(WhatsAppService.name);
    private readonly apiUrl = process.env.EVOLUTION_API_URL || 'http://localhost:8080';
    private readonly apiKey = process.env.EVOLUTION_API_KEY ?? '';
    private readonly instanceName = process.env.EVOLUTION_INSTANCE_NAME || 'SOMA';

    /** Normaliza a solo dígitos y autoformatea celulares de Ecuador (09XXXXXXXX -> 5939XXXXXXXX). */
    formatNumber(number: string): string {
        let clean = (number || '').replace(/\D/g, '');
        if (clean.startsWith('09') && clean.length === 10) clean = '593' + clean.substring(1);
        return clean;
    }

    /** Duración de "escribiendo…" proporcional al largo del texto (naturalidad), con tope. */
    private typingDelayMs(text: string): number {
        const base = 1200;
        const perChar = 35; // ~ velocidad de tipeo humano
        const jitter = Math.floor(Math.random() * 900);
        return Math.min(6000, base + text.length * perChar + jitter);
    }

    /**
     * Verifica si un número existe en WhatsApp antes de enviar (mandar a números muertos
     * ensucia la reputación del instance). Ante cualquier error de la API asume que sí
     * existe, para no bloquear envíos legítimos por una falla transitoria.
     */
    async numberExists(number: string): Promise<boolean> {
        const clean = this.formatNumber(number);
        if (!clean) return false;
        try {
            const res = await fetch(`${this.apiUrl}/chat/whatsappNumbers/${this.instanceName}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'apikey': this.apiKey },
                body: JSON.stringify({ numbers: [clean] }),
            });
            if (!res.ok) return true; // no penalizar por falla de la verificación
            const data = await res.json();
            if (Array.isArray(data) && data.length > 0) {
                const hit = data.find((d: any) => this.formatNumber(d.number) === clean) || data[0];
                return hit?.exists !== false;
            }
            return true;
        } catch {
            return true;
        }
    }

    /**
     * Busca en el historial real de Evolution API si un mensaje con este texto exacto
     * ya salió hacia este número desde `sinceTimestampMs` -- para reconciliar
     * notification_logs que quedaron en 'queued' por un reinicio del backend a mitad
     * de un envío que en realidad SÍ salió (Evolution ya lo había entregado, solo la
     * escritura a la base quedó cortada). Evita reenviar -- y por lo tanto duplicar --
     * un mensaje que el destinatario ya recibió.
     */
    async findRecentDeliveredMessage(number: string, text: string, sinceTimestampMs: number): Promise<boolean> {
        const clean = this.formatNumber(number);
        if (!clean) return false;
        try {
            const res = await fetch(`${this.apiUrl}/chat/findMessages/${this.instanceName}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'apikey': this.apiKey },
                body: JSON.stringify({ where: { key: { remoteJid: `${clean}@s.whatsapp.net`, fromMe: true } } }),
            });
            if (!res.ok) {
                this.logger.warn(`No se pudo consultar historial de WhatsApp para ${clean} (status ${res.status}) -- se asume no entregado.`);
                return false;
            }
            const data = await res.json();
            const records = data?.messages?.records || [];
            return records.some((r: any) => {
                const msgText = r?.message?.conversation
                    || r?.message?.imageMessage?.caption
                    || r?.message?.documentMessage?.caption;
                const ts = Number(r?.messageTimestamp) * 1000; // Evolution usa epoch en segundos
                return msgText === text && ts >= sinceTimestampMs;
            });
        } catch (error) {
            // Ante la duda (API caída, timeout) se asume NO entregado -- entre dejar un
            // mensaje perdido para siempre y reenviarlo de más en un caso raro, es
            // preferible lo segundo.
            this.logger.error(`Fallo al consultar historial de WhatsApp para ${clean}`, error as Error);
            return false;
        }
    }

    async sendText(number: string, text: string): Promise<boolean> {
        const cleanNumber = this.formatNumber(number);
        if (!cleanNumber) return false;

        const delay = this.typingDelayMs(text);
        this.logger.log(`Sending WhatsApp to ${cleanNumber} (typing ${delay}ms)...`);

        try {
            const response = await fetch(`${this.apiUrl}/message/sendText/${this.instanceName}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'apikey': this.apiKey,
                },
                body: JSON.stringify({
                    number: cleanNumber,
                    text: text,
                    // Evolution muestra presencia "escribiendo…" durante `delay` ms antes de enviar,
                    // para que se vea como una persona redactando y no como un bot instantáneo.
                    delay,
                }),
            });

            if (!response.ok) {
                const errorText = await response.text();
                this.logger.error(`Evolution API Error: ${response.status} - ${errorText}`);
                return false;
            }

            const data = await response.json();
            this.logger.log(`WhatsApp accepted by Evolution API: ${JSON.stringify(data)}`);
            return true;
        } catch (error) {
            this.logger.error(`Failed to send WhatsApp: ${error}`);
            return false;
        }
    }

    async sendMedia(number: string, caption: string, media: { content: Buffer; mimeType: 'image/jpeg' | 'image/png' | 'application/pdf'; fileName: string }): Promise<boolean> {
        const cleanNumber = this.formatNumber(number);
        if (!cleanNumber) return false;
        try {
            const response = await fetch(`${this.apiUrl}/message/sendMedia/${this.instanceName}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'apikey': this.apiKey },
                body: JSON.stringify({
                    number: cleanNumber,
                    mediatype: media.mimeType === 'application/pdf' ? 'document' : 'image',
                    mimetype: media.mimeType,
                    caption,
                    media: media.content.toString('base64'),
                    fileName: media.fileName,
                    filename: media.fileName,
                    delay: this.typingDelayMs(caption),
                }),
            });
            if (!response.ok) {
                this.logger.error(`Evolution API media error: ${response.status} - ${await response.text()}`);
                return false;
            }
            return true;
        } catch (error) {
            this.logger.error('Failed to send WhatsApp media', error as Error);
            return false;
        }
    }
}
