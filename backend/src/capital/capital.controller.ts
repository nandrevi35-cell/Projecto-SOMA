import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CapitalBooksService } from './capital-books.service';
import { ExtraSavingsService } from './extra-savings.service';
import { DatabaseService } from '../database.service';
import { memberAccountId } from '../common/member-account';
import {
    ApproveExtraSavingsWithdrawalDto,
    DeliverExtraSavingsWithdrawalDto,
    ExtraSavingsSettingsDto,
    FundingPreviewQueryDto,
    RegisterExtraSavingsDepositDto,
    RejectExtraSavingsWithdrawalDto,
    RequestExtraSavingsWithdrawalDto,
} from './dto/capital.dto';
import { GroupAdmin, entityBody, entityParam, groupParam } from '../common/group-admin/group-admin.decorator';

// Bolsas de capital (docs/ahorro-extra.md §4.2). Las rutas de administración son @Roles('admin');
// las del socio usan SIEMPRE el `sub` del JWT y el servicio comprueba que pertenece al grupo.
@Controller('capital')
export class CapitalController {
    constructor(private readonly books: CapitalBooksService) { }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId')
    getGroupBooks(@Param('groupId', ParseUUIDPipe) groupId: string) {
        return this.books.getGroupBooks(groupId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/funding-preview')
    preview(@Param('groupId', ParseUUIDPipe) groupId: string, @Query() query: FundingPreviewQueryDto) {
        return this.books.previewFunding(groupId, query.amount);
    }

    @Roles('admin')
    @GroupAdmin('read', entityParam('loan', 'loanId'))
    @Get('loans/:loanId/fundings')
    loanFundings(@Param('loanId', ParseUUIDPipe) loanId: string) {
        return this.books.getVentureFundings({ loanId });
    }

    @Roles('admin')
    @GroupAdmin('read', entityParam('activity', 'activityId'))
    @Get('activities/:activityId/fundings')
    activityFundings(@Param('activityId', ParseUUIDPipe) activityId: string) {
        return this.books.getVentureFundings({ activityId });
    }
}

@Controller('extra-savings')
export class ExtraSavingsController {
    constructor(private readonly extraSavings: ExtraSavingsService, private readonly db: DatabaseService) { }

    // ── Socio ──
    @Roles('user')
    @Get('mine/group/:group')
    async getMine(@Param('group') group: string, @CurrentUser() user: AuthUser, @Query('cuenta') account?: string) {
        // `cuenta`: el dueño viendo su cuenta adicional (docs/cuenta-adicional.md).
        return this.extraSavings.getMineBySlugOrId(await memberAccountId(this.db, user, account), group);
    }

    @Roles('user')
    @Post('mine/group/:groupId/withdrawals')
    request(@Param('groupId', ParseUUIDPipe) groupId: string, @Body() dto: RequestExtraSavingsWithdrawalDto, @CurrentUser() user: AuthUser) {
        return this.extraSavings.requestWithdrawal(user.sub, groupId, dto);
    }

    @Roles('user')
    @Post('mine/withdrawals/:id/cancel')
    cancelMine(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
        return this.extraSavings.cancelWithdrawal(id, { userId: user.sub });
    }

    // ── Administración ──
    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/settings')
    settings(@Param('groupId', ParseUUIDPipe) groupId: string) {
        return this.extraSavings.getSettings(groupId);
    }

    @Roles('admin')
    @Post('group/:groupId/settings')
    updateSettings(@Param('groupId', ParseUUIDPipe) groupId: string, @Body() dto: ExtraSavingsSettingsDto, @CurrentUser() user: AuthUser) {
        return this.extraSavings.updateSettings(groupId, dto, user.sub);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/deposits')
    deposits(@Param('groupId', ParseUUIDPipe) groupId: string) {
        return this.extraSavings.listDeposits(groupId);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityBody('intake', 'intakeId', { optional: true }))
    @Post('group/:groupId/deposits')
    deposit(@Param('groupId', ParseUUIDPipe) groupId: string, @Body() dto: RegisterExtraSavingsDepositDto) {
        return this.extraSavings.registerDeposit(groupId, dto);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/withdrawals')
    withdrawals(@Param('groupId', ParseUUIDPipe) groupId: string) {
        return this.extraSavings.listWithdrawals(groupId);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityParam('withdrawal', 'id'))
    @Post('group/:groupId/withdrawals/:id/approve')
    approve(
        @Param('groupId', ParseUUIDPipe) groupId: string,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ApproveExtraSavingsWithdrawalDto,
        @CurrentUser() user: AuthUser,
    ) {
        return this.extraSavings.approveWithdrawal(groupId, id, dto, user.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityParam('withdrawal', 'id'))
    @Post('group/:groupId/withdrawals/:id/reject')
    reject(
        @Param('groupId', ParseUUIDPipe) groupId: string,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: RejectExtraSavingsWithdrawalDto,
        @CurrentUser() user: AuthUser,
    ) {
        return this.extraSavings.rejectWithdrawal(groupId, id, dto.reason, user.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityParam('withdrawal', 'id'))
    @Post('group/:groupId/withdrawals/:id/deliver')
    deliver(
        @Param('groupId', ParseUUIDPipe) groupId: string,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: DeliverExtraSavingsWithdrawalDto,
        @CurrentUser() user: AuthUser,
    ) {
        return this.extraSavings.deliverWithdrawal(groupId, id, dto, user.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityParam('withdrawal', 'id'))
    @Post('group/:groupId/withdrawals/:id/cancel')
    cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
        return this.extraSavings.cancelWithdrawal(id, { admin: user.sub });
    }
}
