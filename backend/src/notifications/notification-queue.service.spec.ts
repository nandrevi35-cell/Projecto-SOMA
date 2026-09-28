import { NotificationQueueService } from './notification-queue.service';

function makeWhatsApp(overrides: Partial<{ delivered: boolean }> = {}) {
    return {
        numberExists: jest.fn().mockResolvedValue(true),
        sendText: jest.fn().mockResolvedValue(true),
        sendMedia: jest.fn().mockResolvedValue(true),
        findRecentDeliveredMessage: jest.fn().mockResolvedValue(overrides.delivered ?? false),
    } as any;
}

function makeDb(stuckRows: any[] = [], sentCount = 0) {
    const queued = new Map(stuckRows.map((row) => [row.id, row]));
    return {
        query: jest.fn().mockImplementation((sql: string, params?: unknown[]) => {
            if (sql.includes('COUNT(*)::int AS count')) return Promise.resolve({ rows: [{ count: sentCount }] });
            if (sql.includes('UPDATE notification_logs') && params?.length) queued.delete(String(sql.includes('SET status = $1') ? params[2] : params[0]));
            if (sql.includes("status = 'queued'")) return Promise.resolve({ rows: [...queued.values()] });
            return Promise.resolve({ rows: [] });
        }),
    } as any;
}

// Con fake timers activos, setImmediate/setTimeout quedan interceptados -- hay que
// avanzarlos explícitamente en vez de esperar que resuelvan solos.
const flushMicrotasks = () => jest.advanceTimersByTimeAsync(0);

describe('NotificationQueueService', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('un mensaje "high" salta adelante de uno "normal" que ya estaba esperando en cola', async () => {
        const whatsapp = makeWhatsApp();
        const service = new NotificationQueueService(whatsapp, makeDb());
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
        const service = new NotificationQueueService(whatsapp, makeDb());

        service.enqueue('0990000001', 'hola', () => { }, { priority: 'high', delaySeconds: 5 });

        // Con delaySeconds=5, a los 5s ya debería haber intentado enviar.
        await jest.advanceTimersByTimeAsync(5_000);
        expect(whatsapp.sendText).toHaveBeenCalledWith('0990000001', 'hola');
    });

    it('envía el comprobante como archivo con el resumen en el pie de WhatsApp', async () => {
        const whatsapp = makeWhatsApp();
        const service = new NotificationQueueService(whatsapp, makeDb());
        const media = { content: Buffer.from('%PDF-test'), mimeType: 'application/pdf' as const, fileName: 'transfer.pdf' };
        service.enqueueMedia('0990000001', 'Cierre SOMA', media, jest.fn(), { delaySeconds: 0 });
        await jest.advanceTimersByTimeAsync(0);
        expect(whatsapp.sendMedia).toHaveBeenCalledWith('0990000001', 'Cierre SOMA', media);
        expect(whatsapp.sendText).not.toHaveBeenCalled();
    });

    it('sin priority ni delaySeconds, se comporta exactamente igual que antes (cola FIFO normal)', async () => {
        const whatsapp = makeWhatsApp();
        const service = new NotificationQueueService(whatsapp, makeDb());
        const sentOrder: string[] = [];
        whatsapp.sendText.mockImplementation(async (phone: string) => { sentOrder.push(phone); return true; });

        service.enqueue('0990000001', 'primero', () => { });
        service.enqueue('0990000002', 'segundo', () => { });

        await jest.advanceTimersByTimeAsync(300_000);

        expect(sentOrder).toEqual(['0990000001', '0990000002']);
    });

    describe('reconciliación al arrancar (onApplicationBootstrap)', () => {
        it('si Evolution API ya entregó el mensaje, lo marca sent sin reenviarlo', async () => {
            const whatsapp = makeWhatsApp({ delivered: true });
            const db = makeDb([{ id: 'log-1', phone: '0990000001', message: 'ya entregado', created_at: '2026-07-07T10:00:00Z' }]);
            const service = new NotificationQueueService(whatsapp, db);

            await service.onApplicationBootstrap();
            await flushMicrotasks();

            expect(whatsapp.findRecentDeliveredMessage).toHaveBeenCalledWith('0990000001', 'ya entregado', new Date('2026-07-07T10:00:00Z').getTime());
            expect(whatsapp.sendText).not.toHaveBeenCalled();
            const updateCall = db.query.mock.calls.find(([sql]: [string]) => sql.includes("SET status = 'sent'"));
            expect(updateCall[1]).toEqual(['log-1']);
            expect(db.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE personal_reminder_deliveries'), ['log-1']);
        });

        it('restaura desde la base el total enviado hoy al iniciar', async () => {
            const whatsapp = makeWhatsApp();
            const db = makeDb([], 37);
            const service = new NotificationQueueService(whatsapp, db);

            await service.onApplicationBootstrap();

            expect(db.query).toHaveBeenCalledWith(expect.stringContaining("AT TIME ZONE 'America/Guayaquil'"), [expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)]);
            expect((service as any).sentToday).toBe(37);
        });

        it('si Evolution API NO tiene registro del mensaje, lo reencola de verdad', async () => {
            const whatsapp = makeWhatsApp({ delivered: false });
            const db = makeDb([{ id: 'log-1', phone: '0990000001', message: 'nunca salió', created_at: '2026-07-07T10:00:00Z' }]);
            const service = new NotificationQueueService(whatsapp, db);

            await service.onApplicationBootstrap();
            await jest.advanceTimersByTimeAsync(400_000);

            expect(whatsapp.sendText).toHaveBeenCalledWith('0990000001', 'nunca salió');
        });

        it('no hace nada si no hay ninguna notificación atascada', async () => {
            const whatsapp = makeWhatsApp();
            const db = makeDb([]);
            const service = new NotificationQueueService(whatsapp, db);

            await service.onApplicationBootstrap();
            await flushMicrotasks();

            expect(whatsapp.findRecentDeliveredMessage).not.toHaveBeenCalled();
            expect(whatsapp.sendText).not.toHaveBeenCalled();
        });
    });

    describe('apagado ordenado (onApplicationShutdown)', () => {
        it('espera a que termine el envío en curso antes de resolver', async () => {
            const whatsapp = makeWhatsApp();
            let resolveSend: (v: boolean) => void;
            whatsapp.sendText.mockImplementation(() => new Promise((resolve) => { resolveSend = resolve; }));
            const service = new NotificationQueueService(whatsapp, makeDb());

            service.enqueue('0990000001', 'hola', () => { }, { delaySeconds: 1 });
            await jest.advanceTimersByTimeAsync(1_000); // dispara el envío, que queda colgado en sendText

            let shutdownResolved = false;
            const shutdownPromise = service.onApplicationShutdown('SIGTERM').then(() => { shutdownResolved = true; });

            await flushMicrotasks();
            expect(shutdownResolved).toBe(false); // el envío todavía no terminó

            resolveSend!(true);
            await shutdownPromise;
            expect(shutdownResolved).toBe(true);
        });

        it('resuelve de inmediato si no hay ningún envío en curso', async () => {
            const whatsapp = makeWhatsApp();
            const service = new NotificationQueueService(whatsapp, makeDb());

            await expect(service.onApplicationShutdown('SIGTERM')).resolves.toBeUndefined();
        });
    });
});
