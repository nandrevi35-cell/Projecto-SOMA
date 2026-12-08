import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { rowsOf } from '../capital/group-cash';
import { openGroupSql } from '../groups/group-closed';
import { SCHEDULED_FROM_MINUTES, ecuadorMinutes } from '../notifications/group-chat.service';
import { LoanOffersService } from './loan-offers.service';
import type { GroupRow } from './loan-suggestions.service';

/**
 * Motor de las propuestas de préstamo por WhatsApp (docs/sugerencias-de-prestamo.md §6): cada
 * 10 minutos de 9:30 a 20:00 de Ecuador (reloj REAL), en cada grupo abierto con el aviso
 * encendido, da un paso de la ronda (LoanOffersService.step): cierra lo vencido y, si nadie
 * tiene una pregunta abierta, le pregunta al siguiente de la fila. Un grupo cerrado no envía.
 */
@Injectable()
export class LoanSuggestionNotifierService {
    private readonly logger = new Logger(LoanSuggestionNotifierService.name);
    private running = false;

    constructor(
        private readonly db: DatabaseService,
        private readonly offers: LoanOffersService,
    ) { }

    @Cron('*/10 8-19 * * *', { name: 'loan-suggestions', timeZone: 'America/Guayaquil' })
    async runScheduled(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            const asked = await this.runAll();
            if (asked) this.logger.log(`Propuestas de préstamo enviadas: ${asked}`);
        } catch (error) {
            this.logger.error(`Propuestas de préstamo: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
            this.running = false;
        }
    }

    async runAll(now = new Date()): Promise<number> {
        if (ecuadorMinutes(now) < SCHEDULED_FROM_MINUTES) return 0;
        const res = await this.db.query(
            `SELECT g.id, g.name, g.slug, g.cycle_year, g.capital_books, g.modules_config, g.annual_rules
               FROM savings_groups g
              WHERE g.modules_config->'loanSuggestions'->>'enabled' = 'true' AND ${openGroupSql('g')}`);
        let asked = 0;
        for (const group of rowsOf<GroupRow>(res)) {
            try {
                if ((await this.offers.step(group, now)) === 'asked') asked++;
            } catch (error) {
                this.logger.error(`Propuestas de préstamo ${group.name}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return asked;
    }
}
