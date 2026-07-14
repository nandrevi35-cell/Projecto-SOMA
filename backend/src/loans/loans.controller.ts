import { Controller, Get, Post, Body, Param, Put, Delete, Patch, ForbiddenException } from '@nestjs/common';
import { LoansService } from './loans.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CreateLoanDto, UpdateLoanStatusDto, RestructureLoanDto, WaiveInterestDto, ConsolidateLoanCapitalDto } from './dto/loans.dto';

@Controller('loans')
export class LoansController {
    constructor(private readonly loansService: LoansService) { }

    @Roles('admin')
    @Post()
    async createLoan(@Body() dto: CreateLoanDto) {
        return this.loansService.createLoan(dto);
    }

    @Roles('admin', 'user')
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
        if (currentUser.role !== 'admin' && currentUser.sub !== userId) {
            throw new ForbiddenException('No puedes acceder a los datos de otro usuario');
        }
        return this.loansService.getLoansByUserInGroup(userId, groupId);
    }

    @Roles('admin')
    @Get('group/:groupId/liquidity')
    async getLiquidity(@Param('groupId') groupId: string) {
        return this.loansService.getLiquidity(groupId);
    }

    @Roles('admin')
    @Put(':id/status')
    async updateLoanStatus(@Param('id') id: string, @Body() body: UpdateLoanStatusDto) {
        return this.loansService.updateLoanStatus(id, body.status);
    }

    @Roles('admin')
    @Delete(':id')
    async deleteLoan(@Param('id') id: string) {
        return this.loansService.deleteLoan(id);
    }

    @Roles('admin')
    @Patch(':id/restructure')
    async restructureLoan(@Param('id') id: string, @Body() body: RestructureLoanDto) {
        return this.loansService.restructureLoan(id, body.newTermMonths);
    }

    @Roles('admin')
    @Post(':id/waive-interest')
    async waiveLoanInterest(@Param('id') id: string, @Body() body: WaiveInterestDto, @CurrentUser() currentUser: AuthUser) {
        return this.loansService.waiveLoanInterest(id, currentUser.sub, body?.chargeIds);
    }

    @Roles('admin')
    @Post(':id/consolidate-capital')
    async consolidateLoanCapital(@Param('id') id: string, @Body() body: ConsolidateLoanCapitalDto, @CurrentUser() currentUser: AuthUser) {
        return this.loansService.consolidateLoanCapital(id, body?.asOfDate, currentUser.sub);
    }
}
