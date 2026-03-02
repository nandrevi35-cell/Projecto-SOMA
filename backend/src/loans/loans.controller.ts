import { Controller, Get, Post, Body, Param, Put, Query, Delete, Patch } from '@nestjs/common';
import { LoansService } from './loans.service';

@Controller('loans')
export class LoansController {
    constructor(private readonly loansService: LoansService) { }

    @Post()
    async createLoan(@Body() dto: { groupId: string, userId: string, amount: number, interestRate: number, termMonths: number, notes?: string }) {
        return this.loansService.createLoan(dto);
    }

    @Get('group/:groupId')
    async getLoansByGroup(@Param('groupId') groupId: string) {
        return this.loansService.getLoansByGroup(groupId);
    }

    @Get('group/:groupId/liquidity')
    async getLiquidity(@Param('groupId') groupId: string) {
        return this.loansService.getLiquidity(groupId);
    }

    @Put(':id/status')
    async updateLoanStatus(@Param('id') id: string, @Body('status') status: 'approved' | 'active' | 'rejected' | 'paid') {
        return this.loansService.updateLoanStatus(id, status);
    }

    @Delete(':id')
    async deleteLoan(@Param('id') id: string) {
        return this.loansService.deleteLoan(id);
    }

    @Patch(':id/restructure')
    async restructureLoan(@Param('id') id: string, @Body('newTermMonths') newTermMonths: number) {
        return this.loansService.restructureLoan(id, newTermMonths);
    }
}
