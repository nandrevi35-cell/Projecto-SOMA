import { Module } from '@nestjs/common';
import { ExtraActivitiesController } from './extra-activities.controller';
import { ExtraActivitiesService } from './extra-activities.service';
import { CapitalModule } from '../capital/capital.module';

@Module({
    imports: [CapitalModule],
    controllers: [ExtraActivitiesController],
    providers: [ExtraActivitiesService],
    exports: [ExtraActivitiesService],
})
export class ExtraActivitiesModule { }
