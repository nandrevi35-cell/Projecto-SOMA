import { Controller, Get, Post, Body, Param, Query } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { Roles } from '../common/decorators/roles.decorator';
import { SendNotificationsDto } from './dto/notifications.dto';

@Controller('groups/:groupId/notifications')
export class NotificationsController {
    constructor(private readonly notificationsService: NotificationsService) { }

    @Roles('admin')
    @Post('send')
    send(@Param('groupId') groupId: string, @Body() body: SendNotificationsDto) {
        return this.notificationsService.sendBatch(groupId, body.recipients, !!body.dryRun);
    }

    @Roles('admin')
    @Get('logs')
    getLogs(
        @Param('groupId') groupId: string,
        @Query('period') period?: string,
        @Query('category') category?: string,
    ) {
        return this.notificationsService.getLogs(groupId, period, category);
    }

    @Roles('admin')
    @Get('queue-size')
    getQueueSize() {
        return { size: this.notificationsService.getQueueSize() };
    }
}
