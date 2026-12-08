import { Module } from '@nestjs/common';
import { LoansController } from './loans.controller';
import { LoansService } from './loans.service';
import { LoanRequestsController } from './loan-requests.controller';
import { LoanRequestsService } from './loan-requests.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { TimeModule } from '../time/time.module';
import { CapitalModule } from '../capital/capital.module';

@Module({
    imports: [NotificationsModule, TimeModule, CapitalModule],
    controllers: [LoansController, LoanRequestsController],
    providers: [LoansService, LoanRequestsService],
    exports: [LoansService, LoanRequestsService],
})
export class LoansModule { }
