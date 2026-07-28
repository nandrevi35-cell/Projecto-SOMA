import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { WhatsAppService } from '../whatsapp.service';

import { TimeModule } from '../time/time.module';
import { HumanizationModule } from '../humanization/humanization.module';

@Module({
    imports: [TimeModule, HumanizationModule],
    controllers: [AuthController],
    providers: [AuthService, WhatsAppService],
})
export class AuthModule { }

