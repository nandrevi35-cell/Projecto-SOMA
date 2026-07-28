import { Injectable, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../database.service';

@Injectable()
export class TimeService implements OnModuleInit {
    // Current offset in milliseconds (cached from DB)
    private offset: number = 0;
    private isSimulated: boolean = false;

    // Sin forwardRef: DatabaseService NO depende de TimeService (no hay ciclo), y el
    // forwardRef rompía el orden de arranque -- Nest llamaba TimeService.onModuleInit
    // (que hace db.query) ANTES de que DatabaseService.onModuleInit creara el pool, y
    // this.pool salía undefined ("Cannot read properties of undefined (reading 'query')").
    // Como dependencia normal, DatabaseService se inicializa primero.
    constructor(private readonly db: DatabaseService) { }

    // Load config from database on startup
    async onModuleInit() {
        await this.loadConfig();
    }

    // Load saved configuration from database
    private async loadConfig() {
        try {
            const result = await this.db.query(
                `SELECT value FROM system_config WHERE key = 'time_simulation'`
            );

            if (result.rows.length > 0) {
                const config = result.rows[0].value;
                this.isSimulated = config.isSimulated || false;
                this.offset = config.offset || 0;

                if (this.isSimulated) {
                    console.log(`🕒 Time System: Loaded SIMULATED TIME from DB (Offset: ${this.offset}ms)`);
                } else {
                    console.log('🕒 Time System: Running in REAL TIME mode');
                }
            } else {
                console.log('🕒 Time System: No saved config, using REAL TIME');
            }
        } catch (error) {
            console.warn('⚠️ Could not load time config from DB:', error.message);
        }
    }

    // Save configuration to database
    private async saveConfig() {
        try {
            const value = JSON.stringify({
                isSimulated: this.isSimulated,
                offset: this.offset
            });

            await this.db.query(
                `INSERT INTO system_config (key, value, updated_at) 
                 VALUES ('time_simulation', $1::jsonb, NOW())
                 ON CONFLICT (key) 
                 DO UPDATE SET value = $1::jsonb, updated_at = NOW()`,
                [value]
            );
        } catch (error) {
            console.error('❌ Failed to save time config to DB:', error.message);
        }
    }

    // Get the current "System Time" (Real or Simulated)
    now(): Date {
        if (!this.isSimulated) {
            return new Date();
        }
        return new Date(Date.now() + this.offset);
    }

    // Set Time Configuration
    async setTime(targetDate: string | null) {
        if (!targetDate) {
            this.isSimulated = false;
            this.offset = 0;
            await this.saveConfig();
            console.log('🕒 Time System: Reset to REAL TIME (saved to DB)');
            return;
        }

        const target = new Date(targetDate);
        if (isNaN(target.getTime())) {
            throw new Error('Invalid date format');
        }

        const realNow = Date.now();
        this.offset = target.getTime() - realNow;
        this.isSimulated = true;
        await this.saveConfig();
        console.log(`🕒 Time System: Set to SIMULATED TIME: ${target.toISOString()} (Offset: ${this.offset}ms) (saved to DB)`);
    }

    // Get Configuration
    getConfig() {
        return {
            isSimulated: this.isSimulated,
            systemTime: this.now().toISOString(),
            realTime: new Date().toISOString(),
            offset: this.offset
        };
    }
}
