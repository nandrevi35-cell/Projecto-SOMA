import { Controller, Get, Post, Put, Body, Param, Query } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationAutomationService } from './notification-automation.service';
import { Roles } from '../common/decorators/roles.decorator';
import { SendNotificationsDto, RunAutomationDto, PreviewAutomationDto } from './dto/notifications.dto';

@Controller('groups/:groupId/notifications')
export class NotificationsController {
    constructor(
        private readonly notificationsService: NotificationsService,
        private readonly automationService: NotificationAutomationService,
    ) { }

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

    @Roles('admin')
    @Get('automation')
    getAutomationConfig(@Param('groupId') groupId: string) {
        return this.automationService.getConfig(groupId);
    }

    @Roles('admin')
    @Put('automation')
    updateAutomationConfig(@Param('groupId') groupId: string, @Body() body: any) {
        return this.automationService.updateConfig(groupId, body);
    }

    @Roles('admin')
    @Post('automation/run')
    runAutomationNow(@Param('groupId') groupId: string, @Body() body: RunAutomationDto) {
        return this.automationService.runNow(groupId, body?.userIds, body?.clearTodayDuplicates);
    }

    @Roles('admin')
    @Post('automation/preview')
    previewAutomation(@Param('groupId') groupId: string, @Body() body: PreviewAutomationDto) {
        return this.automationService.previewGroup(groupId, body.userIds, body.ignoreDedup);
    }
}
