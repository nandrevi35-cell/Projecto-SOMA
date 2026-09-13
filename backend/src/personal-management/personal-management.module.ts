import { Module } from '@nestjs/common';
import { PersonalManagementController } from './personal-management.controller';
import { PersonalManagementService } from './personal-management.service';

@Module({ controllers: [PersonalManagementController], providers: [PersonalManagementService] })
export class PersonalManagementModule {}
