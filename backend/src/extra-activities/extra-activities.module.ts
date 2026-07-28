import { Module } from '@nestjs/common';
import { ExtraActivitiesController } from './extra-activities.controller';
import { ExtraActivitiesService } from './extra-activities.service';

@Module({
    controllers: [ExtraActivitiesController],
    providers: [ExtraActivitiesService],
    exports: [ExtraActivitiesService],
})
export class ExtraActivitiesModule { }
