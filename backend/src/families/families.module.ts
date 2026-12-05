import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { ChargesModule } from '../charges/charges.module';
import { FamiliesController } from './families.controller';
import { FamiliesService } from './families.service';

@Module({
    imports: [NotificationsModule, ChargesModule],
    controllers: [FamiliesController],
    providers: [FamiliesService],
})
export class FamiliesModule { }
