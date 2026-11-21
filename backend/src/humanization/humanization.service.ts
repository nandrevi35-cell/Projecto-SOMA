import { Injectable } from '@nestjs/common';
import { AccessMessageType, buildAccessMessage, buildReceiptMessage, ReceiptMessageInput, ReceiptMessageType } from '../messaging/message-catalog';

type ResponseType = AccessMessageType | ReceiptMessageType;

/** Compatibility facade for the n8n verification endpoint and existing services. */
@Injectable()
export class HumanizationService {
    public getResponse(type: ResponseType, userData: ReceiptMessageInput & { lastName?: string; otp?: string; phoneHint?: string }) {
        const text = type.startsWith('receipt_')
            ? buildReceiptMessage(type as ReceiptMessageType, userData)
            : buildAccessMessage(type as AccessMessageType, userData);

        return { text, delaySeconds: Math.min(45, Math.max(15, Math.ceil(text.length / 8))), type };
    }
}
