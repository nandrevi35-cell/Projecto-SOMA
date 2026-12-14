import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { parseReceiptText } from './receipt-parser';

// Wrapper fino sobre tesseract.js server-side -- mismo motor que ya usa el frontend
// (ReceiptOCRModal.tsx), gratis y sin costo por llamada. Aislado en su propia clase para
// poder mockearlo en tests sin correr OCR real (lento, no determinístico, requiere red
// para bajar los datos de idioma la primera vez).
export interface OcrReading {
    text: string;
    /** Monto de la segunda lectura independiente; null si no se pudo leer. */
    amountCheck: number | null;
}

interface TesseractModule {
    recognize(image: Buffer | string, lang: string): Promise<{ data: { text?: string } }>;
}

// Se carga al usarse (no al arrancar): tesseract.js es pesado y solo lo usan los comprobantes.
function loadTesseract(): TesseractModule {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('tesseract.js') as TesseractModule;
}

/** El monto vale solo si las dos lecturas independientes dan lo mismo. */
export function amountConfirmedByOcr(amount: number | undefined, amountCheck: number | null): boolean {
    return amount !== undefined && amountCheck !== null && Math.abs(amount - amountCheck) < 0.005;
}

@Injectable()
export class OcrService {
    private readonly logger = new Logger(OcrService.name);

    async extractText(imagePath: string): Promise<string> {
        return this.readText(imagePath, loadTesseract());
    }

    /**
     * Lectura para registrar pagos: el texto de siempre más una SEGUNDA lectura del monto,
     * independiente, sobre la imagen procesada de otra forma (gris, sin umbral, más grande).
     * Una sola lectura no basta: el banco de pruebas encontró un $119.50 leído como $119.80
     * que parecía válido (docs/ocr-banco-de-pruebas.md). Contra los 93 pagos reales, las dos
     * lecturas coinciden en 92 y la única diferencia es justo ese error.
     * `amountCheck` es null si la segunda lectura no encontró monto.
     */
    async extractReceipt(imagePath: string): Promise<OcrReading> {
        const Tesseract = loadTesseract();
        const text = await this.readText(imagePath, Tesseract);
        if (parseReceiptText(text).amount === undefined) return { text, amountCheck: null };
        try {
            const input = await sharp(imagePath).resize({ width: 1600 }).grayscale().normalize().png().toBuffer();
            const { data } = await Tesseract.recognize(input, 'spa');
            return { text, amountCheck: parseReceiptText(data.text || '').amount ?? null };
        } catch (error) {
            this.logger.warn(`Segunda lectura del monto falló para ${imagePath}: ${error}`);
            return { text, amountCheck: null };
        }
    }

    private async readText(imagePath: string, Tesseract: TesseractModule): Promise<string> {
        try {
            const input = await this.preprocess(imagePath);
            const { data } = await Tesseract.recognize(input, 'spa');
            const primaryText = data.text || '';
            const primary = parseReceiptText(primaryText);
            // Light account masks disappear at the threshold that removes watermarks.
            // A second reading supplies an explicit destination field, masked or four-digit;
            // the amount, reference and bank date always remain from the primary pass.
            if (primary.bankName === 'Banco Pichincha' && (!primary.destinationAccount || /^\d{1,5}$/.test(primary.destinationAccount))) {
                const secondaryInput = await this.preprocess(imagePath, 220);
                const secondary = await Tesseract.recognize(secondaryInput, 'spa');
                const secondaryParsed = parseReceiptText(secondary.data.text || '');
                const account = secondaryParsed.destinationAccount;
                const normalized = account.replace(/\s|-/g, '');
                if ((/^[*xX•]+\d{4,}$/.test(normalized) || /^\d{4}$/.test(normalized)) && (!primary.destinationAccount || normalized.endsWith(primary.destinationAccount))) {
                    const recipient = !primary.destinationName && /(?:\.{2,}|…)$/.test(secondaryParsed.destinationName)
                        ? `\nNombre: ${secondaryParsed.destinationName}` : '';
                    return `${primaryText}\nCuenta destino: ${normalized}${recipient}`;
                }
            }
            return primaryText;
        } catch (error) {
            this.logger.error(`OCR falló para ${imagePath}: ${error}`);
            throw new Error('El servicio OCR no pudo procesar la imagen', { cause: error });
        }
    }

    // Escala de grises + normalizar contraste + umbral binario + agrandar. Encontrado
    // depurando un caso real: muchos comprobantes de apps bancarias traen una marca de
    // agua repetida gris clara de fondo (ej. "BANCO PICHINCHA" repetido) que se
    // superpone justo al monto y confunde a tesseract -- en un comprobante real de $20.00
    // perfectamente legible a simple vista, el monto no aparecía para nada en el texto
    // crudo sin este preprocesamiento. Con él, tesseract lo lee bien.
    private async preprocess(imagePath: string, threshold = 150): Promise<Buffer | string> {
        try {
            return await sharp(imagePath)
                .resize({ width: threshold === 220 ? 1600 : 1200 })
                .grayscale()
                .normalize()
                .threshold(threshold)
                .png()
                .toBuffer();
        } catch (error) {
            this.logger.warn(`Preprocesamiento de imagen falló para ${imagePath}, se usa la original: ${error}`);
            return imagePath;
        }
    }
}
