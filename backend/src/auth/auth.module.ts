import { Module } from '@nestjs/common';
import { SessionService } from './session.service';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { WhatsAppService } from '../whatsapp.service';

import { TimeModule } from '../time/time.module';
import { HumanizationModule } from '../humanization/humanization.module';

@Module({
    imports: [TimeModule, HumanizationModule],
    controllers: [AuthController],
    providers: [AuthService, WhatsAppService, SessionService],
    exports: [SessionService],
})
export class AuthModule { }

