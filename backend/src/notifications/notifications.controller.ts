import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Controller, Get, Post, Put, Body, Param, Query } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationAutomationService } from './notification-automation.service';
import { Roles } from '../common/decorators/roles.decorator';
import { SendNotificationsDto, RunAutomationDto, PreviewAutomationDto, UpdateAutomationDto } from './dto/notifications.dto';
import { getMessageCatalogPreviews } from '../messaging/message-previews';
import { GroupAdmin, groupParam } from '../common/group-admin/group-admin.decorator';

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
    @GroupAdmin('read', groupParam('groupId'))
    @Get('logs')
    getLogs(
        @Param('groupId') groupId: string,
        @Query('period') period?: string,
        @Query('category') category?: string,
    ) {
        return this.notificationsService.getLogs(groupId, period, category);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('queue-size')
    getQueueSize() {
        return { size: this.notificationsService.getQueueSize() };
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('catalog-preview')
    getCatalogPreview() {
        return getMessageCatalogPreviews();
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('automation')
    getAutomationConfig(@Param('groupId') groupId: string) {
        return this.automationService.getConfig(groupId);
    }

    @Roles('admin')
    @Put('automation')
    updateAutomationConfig(@Param('groupId') groupId: string, @Body() body: UpdateAutomationDto, @CurrentUser() user: AuthUser) {
        return this.automationService.updateConfig(groupId, body, user.sub);
    }

    @Roles('admin')
    @Post('automation/run')
    runAutomationNow(@Param('groupId') groupId: string, @Body() body: RunAutomationDto) {
        return this.automationService.runNow(groupId, body?.userIds, body?.clearTodayDuplicates);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Post('automation/preview')
    previewAutomation(@Param('groupId') groupId: string, @Body() body: PreviewAutomationDto) {
        return this.automationService.previewGroup(groupId, body.userIds, body.ignoreDedup);
    }
}

// Recordatorio semanal de capital pendiente a socios suspendidos: por naturaleza cruza
// grupos (no es una automatización por-grupo como la de arriba), así que vive en su
// propio controller sin el prefijo groups/:groupId. Corre solo por @Cron los lunes
// 8am Ecuador; este endpoint es únicamente para poder probarlo sin esperar al lunes.
@Controller('notifications/suspended-reminder')
export class SuspendedReminderController {
    constructor(private readonly automationService: NotificationAutomationService) { }

    @Roles('admin')
    @Post('run')
    run(@Query('groupId') groupId?: string) {
        return this.automationService.runSuspendedDebtReminder(groupId);
    }
}
