import { Controller, Get, Post, Body, Param, Patch, Delete, Query } from '@nestjs/common';
import { ChargesService } from './charges.service';

@Controller('charges')
export class ChargesController {
    constructor(private readonly chargesService: ChargesService) { }

    @Get('ping')
    ping() {
        return { message: 'pong', timestamp: new Date() };
    }

    @Post('bulk')
    createBulkCharges(@Body() body: { charges: any[] }) {
        return this.chargesService.createBulkCharges(body.charges);
    }

    @Post('batch-pay')
    async batchPay(@Body() body: {
        charges: { id: string, amount: number, fine?: number }[],
        voucherUrl: string,
        notes: string,
        paidAt: string,
        // OCR Fields
        transactionId?: string,
        originName?: string,
        originAccount?: string,
        destinationName?: string,
        destinationAccount?: string,
        bankName?: string,
        rawText?: string,
        groupId?: string
    }) {
        return await this.chargesService.processBatchPayment(body);
    }

    @Post('migrate-voucher-url')
    async migrateVoucherUrl() {
        return this.chargesService.migrateToMultiVouchers();
    }


    @Get('group/:groupId')
    getChargesByGroup(@Param('groupId') groupId: string) {
        return this.chargesService.getChargesByGroup(groupId);
    }

    @Get('vouchers/:id/url')
    getVoucherUrl(@Param('id') id: string) {
        return this.chargesService.getVoucherUrl(id);
    }

    @Get('group/:groupId/collections/:month')
    getMonthlyCollections(@Param('groupId') groupId: string, @Param('month') month: string) {
        return this.chargesService.getMonthlyCollections(groupId, month);
    }

    @Get('group/:groupId/metrics/:month')
    getMonthlyMetrics(@Param('groupId') groupId: string, @Param('month') month: string) {
        return this.chargesService.getMonthlyMetrics(groupId, month);
    }

    @Get('group/:groupId/distribution/:year')
    getInterestDistribution(@Param('groupId') groupId: string, @Param('year') year: string) {
        return this.chargesService.getInterestDistribution(groupId, Number(year));
    }

    @Get('group/:groupId/global-collections')
    getGlobalCollections(@Param('groupId') groupId: string) {
        return this.chargesService.getGlobalCollections(groupId);
    }

    @Get('group/:groupId/vouchers')
    getVouchersByGroup(@Param('groupId') groupId: string, @Query('period') period?: string) {
        return this.chargesService.getVouchersByGroup(groupId, period);
    }

    @Get('user/:userId')
    getChargesByUser(@Param('userId') userId: string) {
        return this.chargesService.getChargesByUser(userId);
    }

    @Get('user/:userId/group/:groupId')
    getChargesByUserInGroup(@Param('userId') userId: string, @Param('groupId') groupId: string) {
        return this.chargesService.getChargesByUserInGroup(userId, groupId);
    }

    @Patch(':id/status')
    async updateChargeStatus(@Param('id') id: string, @Body() body: { status: string, paidAmount?: number, fineAmount?: number, voucherUrl?: string, notes?: string, paidAt?: string }) {
        console.log(`[PATCH] updateChargeStatus: ${id}`, { status: body.status, hasVoucher: !!body.voucherUrl, notesLen: body.notes?.length, paidAt: body.paidAt });
        return await this.chargesService.updateChargeStatus(id, body.status, body.paidAmount, body.fineAmount, body.voucherUrl, body.notes, body.paidAt);
    }

    @Delete(':id')
    deleteCharge(@Param('id') id: string) {
        return this.chargesService.deleteCharge(id);
    }

    @Delete('voucher/by-url')
    deleteVoucher(@Body() body: { voucherUrl: string }) {
        return this.chargesService.deleteVoucher(body.voucherUrl);
    }

    @Delete('voucher/:id')
    deleteVoucherById(@Param('id') id: string) {
        return this.chargesService.deleteVoucherById(id);
    }

    @Delete(':id/revert')
    revertCharge(@Param('id') id: string) {
        return this.chargesService.revertVoucherByChargeId(id);
    }

    @Get(':id/vouchers')
    getVouchersByCharge(@Param('id') id: string) {
        return this.chargesService.getVouchersByCharge(id);
    }

    @Delete('allocation/:allocationId')
    deleteVoucherAllocation(@Param('allocationId') allocationId: string) {
        return this.chargesService.deleteVoucherAllocation(allocationId);
    }

    @Delete('group/:groupId/period/:period')
    deleteMonthlyCharges(@Param('groupId') groupId: string, @Param('period') period: string) {
        return this.chargesService.deleteMonthlyCharges(groupId, period);
    }

    @Patch('group/:groupId/period/:period/due-date')
    updateDueDateByPeriod(
        @Param('groupId') groupId: string,
        @Param('period') period: string,
        @Body() body: { due_date: string, types?: string[] }
    ) {
        return this.chargesService.updateDueDateByPeriod(groupId, period, body.due_date, body.types);
    }
}
