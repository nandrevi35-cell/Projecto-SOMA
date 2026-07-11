import { Controller, Get, Post, Body, Param, Patch, Delete, Query, ForbiddenException } from '@nestjs/common';
import { ChargesService } from './charges.service';
import { CloseoutService } from './closeout.service';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CreateBulkChargesDto, BatchPayDto, UpdateChargeStatusDto, DeleteVoucherDto, DeleteVoucherReasonDto, UpdateDueDateByPeriodDto } from './dto/charges.dto';
import { PreviewCloseoutDto, ApplyCloseoutDto, ReverseCloseoutDto } from './dto/closeout.dto';

@Controller('charges')
export class ChargesController {
    constructor(
        private readonly chargesService: ChargesService,
        private readonly closeoutService: CloseoutService,
    ) { }

    @Public()
    @Get('ping')
    ping() {
        return { message: 'pong', timestamp: new Date() };
    }

    @Roles('admin')
    @Post('bulk')
    createBulkCharges(@Body() body: CreateBulkChargesDto) {
        return this.chargesService.createBulkCharges(body.charges);
    }

    @Roles('admin')
    @Post('batch-pay')
    async batchPay(@Body() body: BatchPayDto) {
        return await this.chargesService.processBatchPayment(body);
    }

    @Roles('admin')
    @Post('migrate-voucher-url')
    async migrateVoucherUrl() {
        return this.chargesService.migrateToMultiVouchers();
    }

    // Fase 4 del plan "Valores Independientes" -- migración retroactiva de un-shot,
    // no expuesta en el frontend. dryRun=true (default) solo reporta sin comprometer nada.
    @Roles('admin')
    @Post('group/:groupId/migrate-loan-split')
    async migrateLoanPaymentSplit(
        @Param('groupId') groupId: string,
        @Query('dryRun') dryRun?: string,
    ) {
        return this.chargesService.migrateLoanPaymentSplit(groupId, dryRun !== 'false');
    }

    @Roles('admin')
    @Get('group/:groupId')
    getChargesByGroup(@Param('groupId') groupId: string) {
        return this.chargesService.getChargesByGroup(groupId);
    }

    @Roles('admin')
    @Get('group/:groupId/collections/:month')
    getMonthlyCollections(@Param('groupId') groupId: string, @Param('month') month: string) {
        return this.chargesService.getMonthlyCollections(groupId, month);
    }

    @Roles('admin')
    @Get('group/:groupId/metrics/:month')
    getMonthlyMetrics(@Param('groupId') groupId: string, @Param('month') month: string) {
        return this.chargesService.getMonthlyMetrics(groupId, month);
    }

    @Roles('admin')
    @Get('group/:groupId/distribution/:year')
    getInterestDistribution(@Param('groupId') groupId: string, @Param('year') year: string) {
        return this.chargesService.getInterestDistribution(groupId, Number(year));
    }

    @Roles('admin')
    @Get('group/:groupId/global-collections')
    getGlobalCollections(@Param('groupId') groupId: string) {
        return this.chargesService.getGlobalCollections(groupId);
    }

    @Roles('admin')
    @Get('group/:groupId/vouchers')
    getVouchersByGroup(@Param('groupId') groupId: string, @Query('period') period?: string) {
        return this.chargesService.getVouchersByGroup(groupId, period);
    }

    @Roles('admin', 'user')
    @Get('user/:userId')
    getChargesByUser(@Param('userId') userId: string, @CurrentUser() currentUser: AuthUser) {
        this.assertSelfOrAdmin(userId, currentUser);
        return this.chargesService.getChargesByUser(userId);
    }

    @Roles('admin', 'user')
    @Get('user/:userId/group/:groupId')
    getChargesByUserInGroup(@Param('userId') userId: string, @Param('groupId') groupId: string, @CurrentUser() currentUser: AuthUser) {
        this.assertSelfOrAdmin(userId, currentUser);
        return this.chargesService.getChargesByUserInGroup(userId, groupId);
    }

    @Roles('admin')
    @Patch(':id/status')
    async updateChargeStatus(@Param('id') id: string, @Body() body: UpdateChargeStatusDto) {
        return await this.chargesService.updateChargeStatus(id, body.status, body.paidAmount, body.fineAmount, body.voucherUrl, body.notes, body.paidAt);
    }

    @Roles('admin')
    @Delete(':id')
    deleteCharge(@Param('id') id: string) {
        return this.chargesService.deleteCharge(id);
    }

    @Roles('admin')
    @Delete('voucher/by-url')
    deleteVoucher(@Body() body: DeleteVoucherDto) {
        return this.chargesService.deleteVoucher(body.voucherUrl);
    }

    @Roles('admin')
    @Delete('voucher/:id')
    deleteVoucherById(
        @Param('id') id: string,
        @Body() body: DeleteVoucherReasonDto,
        @CurrentUser() currentUser: AuthUser,
    ) {
        return this.chargesService.deleteVoucherById(id, body?.reason, currentUser.sub);
    }

    @Roles('admin')
    @Delete(':id/revert')
    revertCharge(@Param('id') id: string) {
        return this.chargesService.revertVoucherByChargeId(id);
    }

    @Roles('admin', 'user')
    @Get(':id/vouchers')
    getVouchersByCharge(@Param('id') id: string) {
        return this.chargesService.getVouchersByCharge(id);
    }

    @Roles('admin')
    @Delete('allocation/:allocationId')
    deleteVoucherAllocation(@Param('allocationId') allocationId: string) {
        return this.chargesService.deleteVoucherAllocation(allocationId);
    }

    @Roles('admin')
    @Delete('group/:groupId/period/:period')
    deleteMonthlyCharges(@Param('groupId') groupId: string, @Param('period') period: string) {
        return this.chargesService.deleteMonthlyCharges(groupId, period);
    }

    @Roles('admin')
    @Patch('group/:groupId/period/:period/due-date')
    updateDueDateByPeriod(
        @Param('groupId') groupId: string,
        @Param('period') period: string,
        @Body() body: UpdateDueDateByPeriodDto
    ) {
        return this.chargesService.updateDueDateByPeriod(groupId, period, body.due_date, body.types);
    }

    @Roles('admin')
    @Post('closeout/preview')
    previewCloseout(@Body() body: PreviewCloseoutDto) {
        return this.closeoutService.buildStatement(body.groupId, body.userId, body.closeoutMonth, body.linkedUserIds || []);
    }

    @Roles('admin')
    @Post('closeout/apply')
    applyCloseout(@Body() body: ApplyCloseoutDto, @CurrentUser() currentUser: AuthUser) {
        return this.closeoutService.applyCloseout(
            body.groupId, body.userId, body.closeoutMonth, body.linkedUserIds || [], body.settleChargeIds || [], currentUser.sub,
        );
    }

    @Roles('admin')
    @Post('closeout/:id/reverse')
    reverseCloseout(@Param('id') id: string, @Body() body: ReverseCloseoutDto, @CurrentUser() currentUser: AuthUser) {
        return this.closeoutService.reverseCloseout(id, currentUser.sub);
    }

    @Roles('admin')
    @Get('closeout/group/:groupId')
    listClosures(@Param('groupId') groupId: string) {
        return this.closeoutService.listClosures(groupId);
    }

    private assertSelfOrAdmin(targetUserId: string, currentUser: AuthUser) {
        if (currentUser.role !== 'admin' && currentUser.sub !== targetUserId) {
            throw new ForbiddenException('No puedes acceder a los datos de otro usuario');
        }
    }
}
