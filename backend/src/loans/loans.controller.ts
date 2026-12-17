import { Controller, Get, Post, Body, Param, Put, Delete, Patch } from '@nestjs/common';
import { LoansService } from './loans.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { DatabaseService } from '../database.service';
import { assertCanReadMemberAccount } from '../common/member-account';
import { CreateLoanDto, UpdateLoanStatusDto, RestructureLoanDto, WaiveInterestDto, ConsolidateLoanCapitalDto, NotifyLoanPlansThisMonthDto } from './dto/loans.dto';
import { GroupAdmin, entityParam, groupBody, groupParam } from '../common/group-admin/group-admin.decorator';

@Controller('loans')
export class LoansController {
    constructor(private readonly loansService: LoansService, private readonly db: DatabaseService) { }

    @Roles('admin')
    @GroupAdmin('write', groupBody('groupId'))
    @Post()
    async createLoan(@Body() dto: CreateLoanDto) {
        return this.loansService.createLoan(dto);
    }

    // Solo admin: devuelve datos de TODOS los miembros. El socio usa las rutas acotadas a él
    // (member-view, charges/user/..., loans/user/...). Antes aceptaba 'user' y cualquier socio
    // con sesión podía leerlo a través de los proxies /api/admin/*.
    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId')
    async getLoansByGroup(@Param('groupId') groupId: string) {
        return this.loansService.getLoansByGroup(groupId);
    }

    @Roles('admin', 'user')
    @Get('user/:userId/group/:groupId')
    async getLoansByUserInGroup(
        @Param('userId') userId: string,
        @Param('groupId') groupId: string,
        @CurrentUser() currentUser: AuthUser,
    ) {
        // El dueño de una cuenta adicional también ve sus préstamos (docs/cuenta-adicional.md).
        await assertCanReadMemberAccount(this.db, currentUser, userId);
        return this.loansService.getLoansByUserInGroup(userId, groupId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/liquidity')
    async getLiquidity(@Param('groupId') groupId: string) {
        return this.loansService.getLiquidity(groupId);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('loan', 'id'))
    @Put(':id/status')
    async updateLoanStatus(@Param('id') id: string, @Body() body: UpdateLoanStatusDto) {
        return this.loansService.updateLoanStatus(id, body.status);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('loan', 'id'))
    @Delete(':id')
    async deleteLoan(@Param('id') id: string) {
        return this.loansService.deleteLoan(id);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('loan', 'id'))
    @Patch(':id/restructure')
    async restructureLoan(@Param('id') id: string, @Body() body: RestructureLoanDto) {
        return this.loansService.restructureLoan(id, body.newTermMonths);
    }

    // Envío manual puntual del plan de pago para los préstamos ya otorgados este mes
    // (los que se dieron antes de existir el aviso automático). Idempotente vía
    // notified_at -- volver a llamarlo no reenvía a quien ya recibió.
    @Roles('admin')
    @Post('notify-plan/this-month')
    async notifyLoanPlansThisMonth(@Body() body: NotifyLoanPlansThisMonthDto) {
        return this.loansService.notifyLoanPlansThisMonth(body?.groupId);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('loan', 'id'))
    @Post(':id/waive-interest')
    async waiveLoanInterest(@Param('id') id: string, @Body() body: WaiveInterestDto, @CurrentUser() currentUser: AuthUser) {
        return this.loansService.waiveLoanInterest(id, currentUser.sub, body?.chargeIds);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('loan', 'id'))
    @Post(':id/consolidate-capital')
    async consolidateLoanCapital(@Param('id') id: string, @Body() body: ConsolidateLoanCapitalDto, @CurrentUser() currentUser: AuthUser) {
        return this.loansService.consolidateLoanCapital(id, body?.asOfDate, currentUser.sub);
    }
}
