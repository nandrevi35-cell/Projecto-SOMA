import { Module } from '@nestjs/common';
import { PersonalManagementController } from './personal-management.controller';
import { PersonalManagementService } from './personal-management.service';
import { ChargesModule } from '../charges/charges.module';

@Module({ imports: [ChargesModule], controllers: [PersonalManagementController], providers: [PersonalManagementService] })
export class PersonalManagementModule {}
