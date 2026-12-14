import { amountConfirmedByOcr, OcrService } from './ocr.service';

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

    it('distingue una caída técnica de un documento ilegible', async () => {
        mockToBuffer.mockResolvedValue(Buffer.from('fake-png'));
        mockRecognize.mockRejectedValue(new Error('tesseract crashed'));

        const service = new OcrService();
        await expect(service.extractText('/app/storage/receipts/x.jpg')).rejects.toThrow('El servicio OCR');
    });
});

describe('destination account recovery',()=>{
    beforeEach(()=>{jest.clearAllMocks();mockToBuffer.mockResolvedValue(Buffer.from('image'));});
    const primary='BANCO PICHINCHA\nTransferencia exitosa\n$ 20,50\nReferencia: 40000001\nFecha: 06/10/2026';
    it('recovers a faint explicit mask without replacing the financial fields',async()=>{
        mockRecognize.mockResolvedValueOnce({data:{text:primary}}).mockResolvedValueOnce({data:{text:'BANCO PICHINCHA\n$999,00\nCuenta destino *** *** 0824'}});
        const result=await new OcrService().extractText('/image.jpg');
        expect(result).toBe(primary+'\nCuenta destino: ******0824');
        expect(result).not.toContain('$999');
    });
    it('preserves four digits from an explicit destination field without inventing a mask',async()=>{
        mockRecognize.mockResolvedValueOnce({data:{text:primary}}).mockResolvedValueOnce({data:{text:'BANCO PICHINCHA\nCuenta destino 0824'}});
        expect(await new OcrService().extractText('/image.jpg')).toBe(primary+'\nCuenta destino: 0824');
    });
    it('adds the printed abbreviated recipient from a clearer Pichincha pass', async()=>{
        const first = primary + '\nA Andrade Velez Nixon |...\nCuenta cestiro 2 0824';
        const second = 'BANCO PICHINCHA\nA Andrade Velez Nixon J...\nCuenta destino 0d 0824';
        mockRecognize.mockResolvedValueOnce({data:{text:first}}).mockResolvedValueOnce({data:{text:second}});
        expect(await new OcrService().extractText('/image.jpg')).toBe(first+'\nCuenta destino: 0824\nNombre: Andrade Velez Nixon J...');
    });
    it('keeps a fully specified primary account when another reading differs',async()=>{
        const text=primary+'\nCuenta destino 1234567890';
        mockRecognize.mockResolvedValueOnce({data:{text}});
        expect(await new OcrService().extractText('/image.jpg')).toBe(text);
        expect(mockRecognize).toHaveBeenCalledTimes(1);
    });
});

describe('OcrService.extractReceipt: segunda lectura independiente del monto', () => {
    beforeEach(() => { jest.clearAllMocks(); mockToBuffer.mockResolvedValue(Buffer.from('image')); });
    const receipt = 'BANCO GUAYAQUIL\nTransferencia exitosa\n$ 119,50\nReferencia: 40000001\nFecha: 06/10/2026';

    it('devuelve el monto de la segunda lectura', async () => {
        mockRecognize.mockResolvedValueOnce({ data: { text: receipt } }).mockResolvedValueOnce({ data: { text: receipt.replace('119,50', '119,80') } });
        expect(await new OcrService().extractReceipt('/image.jpg')).toEqual({ text: receipt, amountCheck: 119.8 });
        expect(mockRecognize).toHaveBeenCalledTimes(2);
    });

    it('no hace la segunda lectura si la primera no encontró monto', async () => {
        mockRecognize.mockResolvedValueOnce({ data: { text: 'Hola' } });
        expect(await new OcrService().extractReceipt('/image.jpg')).toEqual({ text: 'Hola', amountCheck: null });
        expect(mockRecognize).toHaveBeenCalledTimes(1);
    });

    it('si la segunda lectura falla, el monto queda sin confirmar (nunca se inventa)', async () => {
        mockRecognize.mockResolvedValueOnce({ data: { text: receipt } }).mockRejectedValueOnce(new Error('tesseract'));
        expect(await new OcrService().extractReceipt('/image.jpg')).toEqual({ text: receipt, amountCheck: null });
    });

    it('el monto vale solo si las dos lecturas coinciden', () => {
        expect(amountConfirmedByOcr(119.5, 119.5)).toBe(true);
        expect(amountConfirmedByOcr(119.5, 119.8)).toBe(false);
        expect(amountConfirmedByOcr(119.5, null)).toBe(false);
        expect(amountConfirmedByOcr(undefined, 119.5)).toBe(false);
    });
});
