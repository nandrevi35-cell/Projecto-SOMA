import { PGlite } from '@electric-sql/pglite';
import { MigrationBuilder } from 'node-pg-migrate';
import { up } from '../../migrations/1789200000000_admin-2fa-receipt-cap';
import { exceedsAutoAmountCap } from './auto-apply.service';

describe('tope por comprobante del registro automático', () => {
    it('solo frena montos por encima del tope configurado', () => {
        expect(exceedsAutoAmountCap({ max_amount: null }, 5000)).toBe(false);
        expect(exceedsAutoAmountCap(undefined, 5000)).toBe(false);
        expect(exceedsAutoAmountCap({}, 5000)).toBe(false);
        expect(exceedsAutoAmountCap({ max_amount: '150.00' }, 150)).toBe(false);
        expect(exceedsAutoAmountCap({ max_amount: '150.00' }, 150.01)).toBe(true);
        expect(exceedsAutoAmountCap({ max_amount: 100 }, 99.99)).toBe(false);
    });

    it('la columna solo acepta montos positivos (PostgreSQL)', async () => {
        const db = new PGlite();
        try {
            await db.exec('CREATE TABLE auto_payment_config (group_id TEXT PRIMARY KEY, enabled BOOLEAN, daily_cap INT);');
            let sql = '';
            await up({ sql: (value: string) => { sql += value; } } as MigrationBuilder);
            await db.exec(sql);
            await db.query(`INSERT INTO auto_payment_config (group_id, enabled, daily_cap) VALUES ('g', true, 30)`);
            await db.query(`UPDATE auto_payment_config SET max_amount = 150.50 WHERE group_id = 'g'`);
            await expect(db.query(`UPDATE auto_payment_config SET max_amount = 0 WHERE group_id = 'g'`)).rejects.toThrow();
        } finally {
            await db.close();
        }
    }, 30000);
});
