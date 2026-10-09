import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { parseReceiptText } from './receipt-parser';

// Wrapper fino sobre tesseract.js server-side -- mismo motor que ya usa el frontend
// (ReceiptOCRModal.tsx), gratis y sin costo por llamada. Aislado en su propia clase para
// poder mockearlo en tests sin correr OCR real (lento, no determinístico, requiere red
// para bajar los datos de idioma la primera vez).
@Injectable()
export class OcrService {
    private readonly logger = new Logger(OcrService.name);

    async extractText(imagePath: string): Promise<string> {
        const Tesseract = require('tesseract.js');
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
