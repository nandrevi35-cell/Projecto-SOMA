import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import {
    SUCCESS_COMPONENTS,
    ALREADY_VERIFIED_COMPONENTS,
    NOT_FOUND_COMPONENTS,
    APPROVAL_WELCOME_COMPONENTS,
    PASSWORD_RECOVERY_COMPONENTS
} from './responses.data';

@Injectable()
export class HumanizationService implements OnModuleInit {
    private readonly logger = new Logger(HumanizationService.name);

    // Decks para almacenar variaciones pre-generadas
    private deckSuccess: string[] = [];
    private deckAlreadyVerified: string[] = [];
    private deckNotFound: string[] = [];
    private deckApproval: string[] = [];
    private deckRecovery: string[] = [];

    // Punteros para la carta actual en cada mazo
    private ptrSuccess = 0;
    private ptrAlreadyVerified = 0;
    private ptrNotFound = 0;
    private ptrApproval = 0;
    private ptrRecovery = 0;

    onModuleInit() {
        this.generateAndShuffleDecks();
    }

    private generateAndShuffleDecks() {
        this.logger.log('Generating Humanization Decks...');

        this.deckSuccess = this.generateDeck(500, () => this.buildSuccessSentence());
        this.deckAlreadyVerified = this.generateDeck(500, () => this.buildAlreadyVerifiedSentence());
        this.deckNotFound = this.generateDeck(500, () => this.buildNotFoundSentence());
        this.deckApproval = this.generateDeck(500, () => this.buildApprovalSentence());
        this.deckRecovery = this.generateDeck(500, () => this.buildRecoverySentence());

        this.logger.log(`Decks generated. Success: ${this.deckSuccess.length}, Verified: ${this.deckAlreadyVerified.length}, NotFound: ${this.deckNotFound.length}, Approval: ${this.deckApproval.length}, Recovery: ${this.deckRecovery.length}`);
    }

    private generateDeck(count: number, builder: () => string): string[] {
        const deck: string[] = [];
        const seen = new Set<string>();

        for (let i = 0; i < count * 3 && deck.length < count; i++) {
            const sentence = builder();
            if (!seen.has(sentence)) {
                seen.add(sentence);
                deck.push(sentence);
            }
        }

        return this.shuffle(deck);
    }

    private shuffle(array: string[]): string[] {
        let currentIndex = array.length, randomIndex;
        while (currentIndex != 0) {
            randomIndex = Math.floor(Math.random() * currentIndex);
            currentIndex--;
            [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
        }
        return array;
    }

    private pick<T>(arr: T[]): T {
        return arr[Math.floor(Math.random() * arr.length)];
    }

    // --- CONSTRUCTORES DE ORACIONES ---

    private buildSuccessSentence(): string {
        const c = SUCCESS_COMPONENTS;
        const structure = this.pick(c.structures);

        let sentence = structure
            .replace('{greeting}', this.pick(c.greetings))
            .replace('{confirmation}', this.pick(c.confirmations))
            .replace('{nextstep}', this.pick(c.nextsteps))
            .replace('{closing}', this.pick(c.closings));

        return this.cleanSentence(sentence);
    }

    private buildAlreadyVerifiedSentence(): string {
        const c = ALREADY_VERIFIED_COMPONENTS;
        const structure = this.pick(c.structures);

        let sentence = structure
            .replace('{greeting}', this.pick(c.greetings))
            .replace('{confirmation}', this.pick(c.confirmations))
            .replace('{instruction}', this.pick(c.instructions))
            .replace('{closing}', this.pick(c.closings));

        return this.cleanSentence(sentence);
    }

    private buildNotFoundSentence(): string {
        const c = NOT_FOUND_COMPONENTS;
        const structure = this.pick(c.structures);

        let sentence = structure
            .replace('{greeting}', this.pick(c.greetings))
            .replace('{problem}', this.pick(c.problems))
            .replace('{solution}', this.pick(c.solutions))
            .replace('{closing}', this.pick(c.closings));

        return this.cleanSentence(sentence);
    }

    private buildApprovalSentence(): string {
        const c = APPROVAL_WELCOME_COMPONENTS;
        const structure = this.pick(c.structures);

        let sentence = structure
            .replace('{greeting}', this.pick(c.greetings))
            .replace('{announcement}', this.pick(c.announcements))
            .replace('{access}', this.pick(c.access))
            .replace('{invitation}', this.pick(c.invitations))
            .replace('{closing}', this.pick(c.closings));

        return this.cleanSentence(sentence);
    }

    private buildRecoverySentence(): string {
        const c = PASSWORD_RECOVERY_COMPONENTS;
        const structure = this.pick(c.structures);

        let sentence = structure
            .replace('{greeting}', this.pick(c.greetings))
            .replace('{context}', this.pick(c.contexts))
            .replace('{code}', this.pick(c.codeTemplates))
            .replace('{warning}', this.pick(c.warnings))
            .replace('{validity}', this.pick(c.validities))
            .replace('{closing}', this.pick(c.closings));

        return this.cleanSentence(sentence);
    }

    private cleanSentence(sentence: string): string {
        let cleaned = sentence
            .replace(/\s+/g, ' ')
            .replace(/\.\./g, '.')
            .replace(/,\./g, '.')
            .replace(/\. \./g, '.')
            .replace(/^\s+|\s+$/g, '')
            .replace(/\s+\./g, '.')
            .replace(/\s+,/g, ',');

        cleaned = this.removeDuplicatePhrases(cleaned);

        cleaned = cleaned.replace(/\.\s+[a-záéíóúñ]/g, (match) => {
            return match.toUpperCase();
        });

        if (cleaned.length > 0) {
            cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
        }

        return cleaned;
    }

    private removeDuplicatePhrases(text: string): string {
        const sentences = text.split(/(?<=\.)\s*/).filter(s => s.trim());
        const seen = new Set<string>();
        const unique: string[] = [];

        for (const sentence of sentences) {
            const normalized = sentence.toLowerCase().trim().replace(/\.$/, '');

            if (!seen.has(normalized) && normalized.length > 0) {
                seen.add(normalized);
                unique.push(sentence.trim());
            }
        }

        return unique.join(' ');
    }

    // --- CONSUMIDORES ---

    private getNextCard(type: 'success' | 'verified' | 'notfound' | 'approval' | 'recovery'): string {
        if (type === 'success') {
            if (this.ptrSuccess >= this.deckSuccess.length) {
                this.deckSuccess = this.shuffle(this.deckSuccess);
                this.ptrSuccess = 0;
            }
            return this.deckSuccess[this.ptrSuccess++];
        }
        else if (type === 'verified') {
            if (this.ptrAlreadyVerified >= this.deckAlreadyVerified.length) {
                this.deckAlreadyVerified = this.shuffle(this.deckAlreadyVerified);
                this.ptrAlreadyVerified = 0;
            }
            return this.deckAlreadyVerified[this.ptrAlreadyVerified++];
        }
        else if (type === 'approval') {
            if (this.ptrApproval >= this.deckApproval.length) {
                this.deckApproval = this.shuffle(this.deckApproval);
                this.ptrApproval = 0;
            }
            return this.deckApproval[this.ptrApproval++];
        }
        else if (type === 'recovery') {
            if (this.ptrRecovery >= this.deckRecovery.length) {
                this.deckRecovery = this.shuffle(this.deckRecovery);
                this.ptrRecovery = 0;
            }
            return this.deckRecovery[this.ptrRecovery++];
        }
        else {
            if (this.ptrNotFound >= this.deckNotFound.length) {
                this.deckNotFound = this.shuffle(this.deckNotFound);
                this.ptrNotFound = 0;
            }
            return this.deckNotFound[this.ptrNotFound++];
        }
    }

    // --- API PÚBLICA ---

    public getResponse(type: 'success' | 'verified' | 'notfound' | 'approval' | 'recovery', userData: { firstName: string, lastName?: string, otp?: string }) {
        let template = this.getNextCard(type);

        // Lógica de variación de nombres
        let finalName = userData.firstName || 'Usuario';

        if (userData.lastName && Math.random() > 0.7) {
            finalName = `${userData.firstName} ${userData.lastName}`;
        }

        // Reemplazar placeholders
        let text = template.replace(/{name}/g, finalName);

        // Reemplazar OTP si es un mensaje de recuperación
        if (userData.otp) {
            text = text.replace(/{otp}/g, userData.otp);
        }

        // Cálculo de delay humanizado
        const chars = text.length;
        const typingSpeed = this.getRandomInt(4, 10);
        const thinkingTime = this.getRandomInt(8, 25);

        let totalDelay = Math.floor(chars / typingSpeed) + thinkingTime;

        if (totalDelay < 15) totalDelay = 15;
        if (totalDelay > 90) totalDelay = 90;

        return {
            text,
            delaySeconds: totalDelay,
            type
        };
    }

    private getRandomInt(min: number, max: number): number {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }
}
