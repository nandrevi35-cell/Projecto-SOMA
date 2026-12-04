import { Module } from '@nestjs/common';
import { PersonalManagementController } from './personal-management.controller';
import { PersonalManagementService } from './personal-management.service';
import { PersonalInterestService } from './personal-interest.service';
import { PersonalPlansService } from './personal-plans.service';
import { PersonalGoalsService } from './personal-goals.service';
import { ChargesModule } from '../charges/charges.module';

@Module({ imports: [ChargesModule], controllers: [PersonalManagementController], providers: [PersonalManagementService, PersonalInterestService, PersonalPlansService, PersonalGoalsService] })
export class PersonalManagementModule {}
