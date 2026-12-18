import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { BirthdayService } from './birthday.service';
import { GroupAdmin, groupParam } from '../common/group-admin/group-admin.decorator';

export class SetBirthdaysDto {
    @IsBoolean()
    enabled: boolean;
}

/** Felicitaciones de cumpleaños del grupo (docs/cumpleanos.md). */
@Controller('groups')
export class BirthdayController {
    constructor(private readonly birthdays: BirthdayService) { }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/birthdays')
    status(@Param('id') groupId: string) {
        return this.birthdays.getStatus(groupId);
    }

    @Roles('admin')
    @Put(':id/birthdays')
    setEnabled(@Param('id') groupId: string, @Body() body: SetBirthdaysDto, @CurrentUser() user: AuthUser) {
        return this.birthdays.setEnabled(groupId, body.enabled, user?.sub);
    }
}
