import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';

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
            return data.text || '';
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
    private async preprocess(imagePath: string): Promise<Buffer | string> {
        try {
            return await sharp(imagePath)
                .resize({ width: 1200 })
                .grayscale()
                .normalize()
                .threshold(150)
                .png()
                .toBuffer();
        } catch (error) {
            this.logger.warn(`Preprocesamiento de imagen falló para ${imagePath}, se usa la original: ${error}`);
            return imagePath;
        }
    }
}
