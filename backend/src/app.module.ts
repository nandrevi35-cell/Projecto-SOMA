import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { TimeModule } from './time/time.module';
import { GroupsModule } from './groups/groups.module';
import { ChargesModule } from './charges/charges.module';
import { HumanizationModule } from './humanization/humanization.module';
import { LoansModule } from './loans/loans.module';
import { ExtraActivitiesModule } from './extra-activities/extra-activities.module';
import { WebhookModule } from './webhook/webhook.module';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), TimeModule, AuthModule, GroupsModule, ChargesModule, HumanizationModule, LoansModule, ExtraActivitiesModule, WebhookModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule { }
