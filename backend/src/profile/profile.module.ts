import { Module } from '@nestjs/common';
import { HumanizationModule } from '../humanization/humanization.module';
import { AccountDeletionService } from './account-deletion.service';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';

@Module({ imports: [HumanizationModule], controllers: [ProfileController], providers: [ProfileService, AccountDeletionService] })
export class ProfileModule {}
