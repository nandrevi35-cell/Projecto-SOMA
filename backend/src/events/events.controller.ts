import { Controller, Get, Param, Query } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { EventsService } from './events.service';

@Controller('events')
export class EventsController {
    constructor(private readonly eventsService: EventsService) { }

    @Roles('admin')
    @Get('group/:groupId')
    async listForGroup(@Param('groupId') groupId: string, @Query('period') period?: string) {
        const now = new Date();
        const resolvedPeriod = period || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        return this.eventsService.listForGroupPeriod(groupId, resolvedPeriod);
    }
}
