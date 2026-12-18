import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { ApproveLoanRequestDto, CreateLoanRequestDto, RejectLoanRequestDto } from './dto/loans.dto';
import { LoanRequestsService } from './loan-requests.service';
import { GroupAdmin, entityParam, groupParam } from '../common/group-admin/group-admin.decorator';

// Rutas del socio: el socio es SIEMPRE el `sub` del JWT, nunca un userId del cliente, y el
// servicio comprueba que pertenece al grupo. Rutas de la administración: @Roles('admin').
@Controller('loan-requests')
export class LoanRequestsController {
    constructor(private readonly loanRequests: LoanRequestsService) { }

    @Roles('user')
    @Get('mine/group/:group')
    getMine(@Param('group') group: string, @CurrentUser() currentUser: AuthUser) {
        return this.loanRequests.getMine(currentUser.sub, group);
    }

    @Roles('user')
    @Post()
    create(@Body() dto: CreateLoanRequestDto, @CurrentUser() currentUser: AuthUser) {
        return this.loanRequests.create(currentUser.sub, dto);
    }

    @Roles('user')
    @Post(':id/cancel')
    cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() currentUser: AuthUser) {
        return this.loanRequests.cancel(currentUser.sub, id);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/history')
    history(@Param('groupId', ParseUUIDPipe) groupId: string) {
        return this.loanRequests.getHistory(groupId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId')
    listForGroup(@Param('groupId', ParseUUIDPipe) groupId: string) {
        return this.loanRequests.listForGroup(groupId);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('loanRequest', 'id'))
    @Post(':id/approve')
    approve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveLoanRequestDto, @CurrentUser() currentUser: AuthUser) {
        return this.loanRequests.approve(id, currentUser.sub, dto);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('loanRequest', 'id'))
    @Post(':id/reject')
    reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectLoanRequestDto, @CurrentUser() currentUser: AuthUser) {
        return this.loanRequests.reject(id, currentUser.sub, dto.reason);
    }
}
