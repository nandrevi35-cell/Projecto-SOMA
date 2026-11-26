import { Module } from '@nestjs/common';
import { ChargesModule } from '../charges/charges.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CapitalModule } from './capital.module';
import { CapitalController, ExtraSavingsController } from './capital.controller';
import { ExtraSavingsService } from './extra-savings.service';

@Module({
    imports: [CapitalModule, ChargesModule, NotificationsModule],
    controllers: [CapitalController, ExtraSavingsController],
    providers: [ExtraSavingsService],
    exports: [ExtraSavingsService],
})
export class ExtraSavingsModule { }
