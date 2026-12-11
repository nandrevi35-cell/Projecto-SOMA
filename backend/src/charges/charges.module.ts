import { Module } from '@nestjs/common';
import { CashStatementService } from './cash-statement.service';
import { ChargesController } from './charges.controller';
import { ChargesService } from './charges.service';
import { ChargesReportsService } from './charges-reports.service';
import { ChargesMigrationsService } from './charges-migrations.service';
import { ChargesSuspensionService } from './charges-suspension.service';
import { AnnualCloseoutService } from './annual-closeout.service';
import { AllocationService } from './allocation.service';
import { OcrService } from './ocr.service';
import { LedgerIntegrityService } from './ledger-integrity.service';
import { FailedMonthsService } from './failed-months.service';
import { GroupWelcomeService } from './group-welcome.service';
import { AdminFeePayoutService } from './admin-fee-payout.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { HumanizationModule } from '../humanization/humanization.module';
import { CapitalModule } from '../capital/capital.module';

import { VoluntarySavingsService } from './voluntary-savings.service';
@Module({
    imports: [NotificationsModule, HumanizationModule, CapitalModule],
    controllers: [ChargesController],
    providers: [ChargesService, ChargesReportsService, ChargesMigrationsService, ChargesSuspensionService, AnnualCloseoutService, AllocationService, OcrService, LedgerIntegrityService, FailedMonthsService, CashStatementService, GroupWelcomeService, AdminFeePayoutService, VoluntarySavingsService],
    exports: [ChargesService, ChargesReportsService, CashStatementService, ChargesMigrationsService, ChargesSuspensionService, AllocationService, OcrService, FailedMonthsService, GroupWelcomeService, AdminFeePayoutService, VoluntarySavingsService],
})
export class ChargesModule { }
