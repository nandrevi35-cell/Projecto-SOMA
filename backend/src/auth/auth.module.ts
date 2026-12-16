import { Module } from '@nestjs/common';
import { SessionService } from './session.service';
import { DeviceLinkService } from './device-link.service';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { WhatsappVerificationController } from './whatsapp-verification.controller';
import { WhatsAppService } from '../whatsapp.service';
import { WhatsappVerificationRecoveryService } from './whatsapp-verification-recovery.service';

import { TimeModule } from '../time/time.module';
import { HumanizationModule } from '../humanization/humanization.module';

@Module({
    imports: [TimeModule, HumanizationModule],
    controllers: [AuthController, WhatsappVerificationController],
    providers: [AuthService, WhatsAppService, SessionService, WhatsappVerificationRecoveryService, DeviceLinkService],
    exports: [SessionService],
})
export class AuthModule { }

