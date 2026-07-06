import { NotFoundException } from '@nestjs/common';
import { ReceiptReviewService } from './receipt-review.service';

function makeDb(rows: any[]) {
    return { query: jest.fn().mockResolvedValue({ rows }) } as any;
}

describe('ReceiptReviewService', () => {
    it('lista las decisiones recientes con el límite pedido', async () => {
        const db = makeDb([{ intake_id: 'intake-1' }]);
        const service = new ReceiptReviewService(db);

        const result = await service.listRecent(10);

        expect(result).toEqual([{ intake_id: 'intake-1' }]);
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('LIMIT $1'), [10]);
    });

    it('devuelve la ruta y el mimetype de la imagen de un intake existente', async () => {
        const db = makeDb([{ image_path: '/app/storage/receipts/2026-07-06/x.jpg', mimetype: 'image/jpeg' }]);
        const service = new ReceiptReviewService(db);

        const result = await service.getImagePath('intake-1');

        expect(result).toEqual({ imagePath: '/app/storage/receipts/2026-07-06/x.jpg', mimetype: 'image/jpeg' });
    });

    it('lanza NotFoundException si el intake no existe', async () => {
        const db = makeDb([]);
        const service = new ReceiptReviewService(db);

        await expect(service.getImagePath('no-existe')).rejects.toThrow(NotFoundException);
    });
});
