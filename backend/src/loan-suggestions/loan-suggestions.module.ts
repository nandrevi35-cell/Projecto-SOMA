import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { TimeModule } from '../time/time.module';
import { CapitalModule } from '../capital/capital.module';
import { ChargesModule } from '../charges/charges.module';
import { LoanSuggestionsController } from './loan-suggestions.controller';
import { LoanSuggestionsService } from './loan-suggestions.service';
import { LoanSuggestionNotifierService } from './loan-suggestion-notifier.service';
import { LoanOffersService } from './loan-offers.service';
import { LoansModule } from '../loans/loans.module';

// Sugerencias de préstamo para el 65 % y sus propuestas por WhatsApp, de una en una
// (docs/sugerencias-de-prestamo.md). Escribe solo en loan_suggestion_offers; las solicitudes,
// con LoanRequestsService.
@Module({
    imports: [NotificationsModule, TimeModule, CapitalModule, ChargesModule, LoansModule],
    controllers: [LoanSuggestionsController],
    providers: [LoanSuggestionsService, LoanSuggestionNotifierService, LoanOffersService],
    exports: [LoanSuggestionsService, LoanOffersService],
})
export class LoanSuggestionsModule { }
