import { Module } from '@nestjs/common';
import { LoansController } from './loans.controller';
import { LoansService } from './loans.service';
import { LoanRequestsController } from './loan-requests.controller';
import { LoanRequestsService } from './loan-requests.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { TimeModule } from '../time/time.module';

@Module({
    imports: [NotificationsModule, TimeModule],
    controllers: [LoansController, LoanRequestsController],
    providers: [LoansService, LoanRequestsService],
    exports: [LoansService],
})
export class LoansModule { }
