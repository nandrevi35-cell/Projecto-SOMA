import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { TimeModule } from '../time/time.module';
import { CapitalModule } from '../capital/capital.module';
import { ChargesModule } from '../charges/charges.module';
import { LoanSuggestionsController } from './loan-suggestions.controller';
import { LoanSuggestionsService } from './loan-suggestions.service';
import { LoanSuggestionNotifierService } from './loan-suggestion-notifier.service';

// Solo lee (y envía WhatsApp con la cola de siempre): sugerencias de préstamo para el 65 %.
@Module({
    imports: [NotificationsModule, TimeModule, CapitalModule, ChargesModule],
    controllers: [LoanSuggestionsController],
    providers: [LoanSuggestionsService, LoanSuggestionNotifierService],
    exports: [LoanSuggestionsService],
})
export class LoanSuggestionsModule { }
