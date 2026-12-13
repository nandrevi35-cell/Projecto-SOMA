import { Module } from '@nestjs/common';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';
import { LiquiditySavingsService } from './liquidity-savings.service';
import { TimeModule } from '../time/time.module';
import { ChargesModule } from '../charges/charges.module';

// Importa TimeModule (que exporta el TimeService compartido) en vez de proveer su propia
// instancia de TimeService. Con una instancia propia, GroupsService corría con un reloj
// aparte: cuando el admin cambiaba el "Reloj Global" simulado (TimeController, sobre la
// instancia de TimeModule), la de Groups no se enteraba -> relojes divergentes.
@Module({
    imports: [ChargesModule, TimeModule],
    controllers: [GroupsController],
    providers: [GroupsService, LiquiditySavingsService],
    exports: [GroupsService],
})
export class GroupsModule { }
