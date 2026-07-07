import { Module } from '@nestjs/common';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';
import { DatabaseService } from '../database.service';

@Module({
    controllers: [EventsController],
    providers: [EventsService, DatabaseService],
})
export class EventsModule { }
