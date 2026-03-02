
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database.service';

async function bootstrap() {
    const app = await NestFactory.createApplicationContext(AppModule);
    const db = app.get(DatabaseService);

    console.log('--- DEBUGGING VOUCHERS ---');

    // 1. List all Groups to identify the one we are interested in (or just list all)
    const groups = await db.query('SELECT id, name FROM savings_groups');
    console.log('Groups:', groups.rows);

    // 2. List all Vouchers
    const vouchers = await db.query('SELECT id, amount, date, group_id, created_at FROM vouchers ORDER BY created_at DESC LIMIT 5');
    console.log('\\nLatest 5 Vouchers:', vouchers.rows);

    if (vouchers.rows.length > 0) {
        const vId = vouchers.rows[0].id;
        // 3. Check allocations for the latest voucher
        const allocs = await db.query('SELECT * FROM voucher_allocations WHERE voucher_id = $1', [vId]);
        console.log(`\\nAllocations for Voucher ${vId}:`, allocs.rows);

        if (allocs.rows.length > 0) {
            const cId = allocs.rows[0].charge_id;
            // 4. Check the charge associated
            const charge = await db.query('SELECT id, amount, group_id FROM charges WHERE id = $1', [cId]);
            console.log(`\\nCharge details for ${cId}:`, charge.rows);
        }
    } else {
        console.log('\\nNO VOUCHERS FOUND IN TABLE.');
    }

    await app.close();
}

bootstrap();
