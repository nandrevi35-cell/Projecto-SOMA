import { Module } from '@nestjs/common';
import { ExtraActivitiesController } from './extra-activities.controller';
import { ExtraActivitiesService } from './extra-activities.service';
import { DatabaseService } from '../database.service';

@Module({
    controllers: [ExtraActivitiesController],
    providers: [ExtraActivitiesService, DatabaseService],
    exports: [ExtraActivitiesService],
})
export class ExtraActivitiesModule { }
