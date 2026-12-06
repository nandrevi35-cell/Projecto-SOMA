import { UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';

/**
 * Comprueba el secreto compartido de los webhooks de n8n (`x-webhook-secret` contra
 * WHATSAPP_RECEIPT_WEBHOOK_SECRET) en tiempo constante. Con `!==` el tiempo de respuesta
 * dependía de cuántos caracteres coincidían. Se comparan los SHA-256 para que también la
 * longitud quede oculta (timingSafeEqual exige el mismo largo).
 */
export function isValidWebhookSecret(provided: unknown, expected = process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET): boolean {
    if (!expected || typeof provided !== 'string' || !provided) return false;
    const digest = (value: string) => createHash('sha256').update(value).digest();
    return timingSafeEqual(digest(provided), digest(expected));
}

export function assertWebhookSecret(provided: unknown): void {
    if (!isValidWebhookSecret(provided)) throw new UnauthorizedException('Secreto de webhook inválido');
}
