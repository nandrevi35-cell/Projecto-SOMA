import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { LoanSuggestionsService } from './loan-suggestions.service';

export class SetLoanSuggestionsDto {
    @IsBoolean()
    enabled: boolean;

    @IsBoolean()
    test: boolean;
}

/**
 * Sugerencias de préstamo para llegar al umbral del cierre (docs/sugerencias-de-prestamo.md).
 * El socio solo ve lo suyo (siempre el `sub` del JWT); la administración, todo el grupo.
 */
@Controller()
export class LoanSuggestionsController {
    constructor(private readonly suggestions: LoanSuggestionsService) { }

    @Roles('user')
    @Get('loan-suggestions/mine/group/:group')
    mine(@Param('group') group: string, @CurrentUser() user: AuthUser) {
        return this.suggestions.getMemberView(user.sub, group);
    }

    @Roles('admin')
    @Get('loan-suggestions/group/:group')
    forGroup(@Param('group') group: string) {
        return this.suggestions.getGroupView(group);
    }

    @Roles('admin')
    @Get('groups/:id/loan-suggestions')
    config(@Param('id') groupId: string) {
        return this.suggestions.getConfig(groupId);
    }

    @Roles('admin')
    @Put('groups/:id/loan-suggestions')
    setConfig(@Param('id') groupId: string, @Body() body: SetLoanSuggestionsDto, @CurrentUser() user: AuthUser) {
        return this.suggestions.setConfig(groupId, { enabled: body.enabled, test: body.test }, user?.sub);
    }
}
