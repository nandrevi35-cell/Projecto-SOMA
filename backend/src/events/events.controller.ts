import { Controller, Get, Param, Query } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { EventsService } from './events.service';
import { ecuadorPeriodKey } from '../notifications/fine-utils';

@Controller('events')
export class EventsController {
    constructor(private readonly eventsService: EventsService) { }

    @Roles('admin')
    @Get('group/:groupId')
    async listForGroup(@Param('groupId') groupId: string, @Query('period') period?: string) {
        const resolvedPeriod = period || ecuadorPeriodKey();
        return this.eventsService.listForGroupPeriod(groupId, resolvedPeriod);
    }
}
