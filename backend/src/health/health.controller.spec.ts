import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
    it('devuelve ok cuando la base responde', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }) } as any;
        const controller = new HealthController(db);

        const res = await controller.check();

        expect(res).toMatchObject({ status: 'ok', db: 'up' });
        expect(db.query).toHaveBeenCalledWith('SELECT 1');
    });

    it('lanza 503 cuando la base está caída', async () => {
        const db = { query: jest.fn().mockRejectedValue(new Error('connection refused')) } as any;
        const controller = new HealthController(db);

        await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
    });
});
