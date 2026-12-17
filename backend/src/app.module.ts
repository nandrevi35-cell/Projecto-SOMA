import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { AppController } from './app.controller';
import { HealthController } from './health/health.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database.module';
import { AuthModule } from './auth/auth.module';
import { TimeModule } from './time/time.module';
import { GroupsModule } from './groups/groups.module';
import { ChargesModule } from './charges/charges.module';
import { HumanizationModule } from './humanization/humanization.module';
import { LoansModule } from './loans/loans.module';
import { LoanSuggestionsModule } from './loan-suggestions/loan-suggestions.module';
import { ExtraActivitiesModule } from './extra-activities/extra-activities.module';
import { ExtraSavingsModule } from './capital/extra-savings.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ReceiptsModule } from './receipts/receipts.module';
import { EventsModule } from './events/events.module';
import { PersonalManagementModule } from './personal-management/personal-management.module';
import { FamiliesModule } from './families/families.module';
import { ProfileModule } from './profile/profile.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { MobileReleaseModule } from './mobile-release/mobile-release.module';
import { TutorialsModule } from './tutorials/tutorials.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    // Provee el ThrottlerGuard usado SOLO en las rutas públicas de auth (login,
    // registro, recuperación) contra fuerza bruta -- ver AuthController. No se registra
    // como APP_GUARD global a propósito: throttlear los endpoints de datos rompería el
    // polling normal del panel admin. El límite por ruta lo fija cada @Throttle.
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 60 }]),
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET,
      signOptions: { expiresIn: '12h' },
    }),
    DatabaseModule,
    MobileReleaseModule,
    TutorialsModule,
    TimeModule, AuthModule, GroupsModule, ChargesModule, HumanizationModule, LoansModule, LoanSuggestionsModule, ExtraActivitiesModule, ExtraSavingsModule, NotificationsModule, ReceiptsModule, EventsModule, PersonalManagementModule, FamiliesModule, ProfileModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule { }
