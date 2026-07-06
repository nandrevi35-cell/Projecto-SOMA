import { OcrService } from './ocr.service';

const mockToBuffer = jest.fn();
jest.mock('sharp', () => {
    const chain: any = {};
    chain.resize = jest.fn(() => chain);
    chain.grayscale = jest.fn(() => chain);
    chain.normalize = jest.fn(() => chain);
    chain.threshold = jest.fn(() => chain);
    chain.png = jest.fn(() => chain);
    chain.toBuffer = (...args: any[]) => mockToBuffer(...args);
    return jest.fn(() => chain);
});

const mockRecognize = jest.fn();
jest.mock('tesseract.js', () => ({
    recognize: (...args: any[]) => mockRecognize(...args),
}));

describe('OcrService.extractText', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('preprocesa la imagen (escala de grises + normalizar + umbral) antes de correr tesseract', async () => {
        mockToBuffer.mockResolvedValue(Buffer.from('fake-png'));
        mockRecognize.mockResolvedValue({ data: { text: '$ 20.00' } });

        const service = new OcrService();
        const result = await service.extractText('/app/storage/receipts/x.jpg');

        expect(result).toBe('$ 20.00');
        expect(mockRecognize).toHaveBeenCalledWith(expect.any(Buffer), 'spa');
    });

    it('si el preprocesamiento de la imagen falla, usa la imagen original en vez de romper', async () => {
        mockToBuffer.mockRejectedValue(new Error('formato no soportado'));
        mockRecognize.mockResolvedValue({ data: { text: 'texto de la original' } });

        const service = new OcrService();
        const result = await service.extractText('/app/storage/receipts/x.jpg');

        expect(result).toBe('texto de la original');
        expect(mockRecognize).toHaveBeenCalledWith('/app/storage/receipts/x.jpg', 'spa');
    });

    it('devuelve string vacío si tesseract falla, sin lanzar', async () => {
        mockToBuffer.mockResolvedValue(Buffer.from('fake-png'));
        mockRecognize.mockRejectedValue(new Error('tesseract crashed'));

        const service = new OcrService();
        const result = await service.extractText('/app/storage/receipts/x.jpg');

        expect(result).toBe('');
    });
});
