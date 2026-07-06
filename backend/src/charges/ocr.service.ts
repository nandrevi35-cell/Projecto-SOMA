import { Injectable, Logger } from '@nestjs/common';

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
            const { data } = await Tesseract.recognize(imagePath, 'spa');
            return data.text || '';
        } catch (error) {
            this.logger.error(`OCR falló para ${imagePath}: ${error}`);
            return '';
        }
    }
}
