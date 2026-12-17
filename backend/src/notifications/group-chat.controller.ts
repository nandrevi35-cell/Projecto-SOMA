import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { GroupChatService } from './group-chat.service';
import { GroupAdmin, groupParam } from '../common/group-admin/group-admin.decorator';

export class SetGroupChatDto {
    @IsBoolean()
    enabled: boolean;

    @IsBoolean()
    test: boolean;
}

/** Mensajes al chat del grupo de WhatsApp (docs/mensajes-al-grupo.md). */
@Controller('groups')
export class GroupChatController {
    constructor(private readonly groupChat: GroupChatService) { }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/group-chat-messages')
    status(@Param('id') groupId: string) {
        return this.groupChat.getStatus(groupId);
    }

    @Roles('admin')
    @Put(':id/group-chat-messages')
    set(@Param('id') groupId: string, @Body() body: SetGroupChatDto, @CurrentUser() user: AuthUser) {
        return this.groupChat.setConfig(groupId, { enabled: body.enabled, test: body.test }, user?.sub);
    }
}
