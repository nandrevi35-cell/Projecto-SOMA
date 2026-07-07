import { NotificationQueueService } from './notification-queue.service';

function makeWhatsApp() {
    return {
        numberExists: jest.fn().mockResolvedValue(true),
        sendText: jest.fn().mockResolvedValue(true),
    } as any;
}

describe('NotificationQueueService', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('un mensaje "high" salta adelante de uno "normal" que ya estaba esperando en cola', async () => {
        const whatsapp = makeWhatsApp();
        const service = new NotificationQueueService(whatsapp);
        const sentOrder: string[] = [];
        whatsapp.sendText.mockImplementation(async (phone: string) => { sentOrder.push(phone); return true; });

        // El primero en encolarse arranca a procesarse de inmediato (no hay nada que
        // pueda reordenar uno que ya está "en vuelo") -- la prioridad importa para el
        // que todavía está esperando en cola.
        service.enqueue('0990000001', 'en vuelo', () => { });
        service.enqueue('0990000002', 'recordatorio', () => { });
        service.enqueue('0990000003', 'estado comprobante', () => { }, { priority: 'high' });

        await jest.advanceTimersByTimeAsync(400_000);

        expect(sentOrder).toEqual(['0990000001', '0990000003', '0990000002']);
    });

    it('usa el delaySeconds explícito en vez del rango aleatorio general cuando se pasa', async () => {
        const whatsapp = makeWhatsApp();
        const service = new NotificationQueueService(whatsapp);

        service.enqueue('0990000001', 'hola', () => { }, { priority: 'high', delaySeconds: 5 });

        // Con delaySeconds=5, a los 5s ya debería haber intentado enviar.
        await jest.advanceTimersByTimeAsync(5_000);
        expect(whatsapp.sendText).toHaveBeenCalledWith('0990000001', 'hola');
    });

    it('sin priority ni delaySeconds, se comporta exactamente igual que antes (cola FIFO normal)', async () => {
        const whatsapp = makeWhatsApp();
        const service = new NotificationQueueService(whatsapp);
        const sentOrder: string[] = [];
        whatsapp.sendText.mockImplementation(async (phone: string) => { sentOrder.push(phone); return true; });

        service.enqueue('0990000001', 'primero', () => { });
        service.enqueue('0990000002', 'segundo', () => { });

        await jest.advanceTimersByTimeAsync(300_000);

        expect(sentOrder).toEqual(['0990000001', '0990000002']);
    });
});
