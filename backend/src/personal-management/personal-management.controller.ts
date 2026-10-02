import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { ConfirmObligationDto, CreateCategoryDto, CreateObligationDto, CreatePersonalLoanDto, CreatePersonalLoanPaymentDto, CreateProfileDto, CreateRecurrenceDto, CreateTransactionDto, DeactivateObligationDto, LinkGroupDto, PostponeObligationDto, SetPersonalCategoryBudgetDto } from './dto/personal.dto';
import { PersonalManagementService } from './personal-management.service';

@Controller('personal-management')
@Roles('admin')
export class PersonalManagementController {
    constructor(private readonly service: PersonalManagementService) {}
    @Get() list() { return this.service.listProfiles(); }
    @Post(':userId/profile') createProfile(@Param('userId') userId: string, @Body() dto: CreateProfileDto) { return this.service.createProfile(userId, dto); }
    @Get('me')
    @Roles('admin', 'user')
    myDashboard(@CurrentUser() actor: AuthUser, @Query('month') month?: string) { return this.service.getDashboard(actor.sub, month); }
    @Get(':userId') dashboard(@Param('userId') userId: string, @Query('month') month?: string) { return this.service.getDashboard(userId, month); }
    @Post(':userId/transactions') transaction(@Param('userId') userId: string, @Body() dto: CreateTransactionDto, @CurrentUser() actor: AuthUser) { return this.service.createTransaction(userId, dto, actor.sub); }
    @Post(':userId/recurrences') recurrence(@Param('userId') userId: string, @Body() dto: CreateRecurrenceDto, @CurrentUser() actor: AuthUser) { return this.service.createRecurrence(userId, dto, actor.sub); }
    @Post(':userId/recurrences/:recurrenceId/deactivate') deactivateRecurrence(@Param('userId') userId: string, @Param('recurrenceId') id: string, @CurrentUser() actor: AuthUser) { return this.service.deactivateRecurrence(userId, id, actor.sub); }
    @Post(':userId/obligations') obligation(@Param('userId') userId: string, @Body() dto: CreateObligationDto, @CurrentUser() actor: AuthUser) { return this.service.createObligation(userId, dto, actor.sub); }
    @Post(':userId/obligations/:obligationId/confirm') confirmObligation(@Param('userId') userId: string, @Param('obligationId') id: string, @Body() dto: ConfirmObligationDto, @CurrentUser() actor: AuthUser) { return this.service.confirmObligation(userId, id, dto.dueOn, actor.sub); }
    @Post(':userId/obligations/:obligationId/deactivate') deactivateObligation(@Param('userId') userId: string, @Param('obligationId') id: string, @Body() dto: DeactivateObligationDto) { return this.service.deactivateObligation(userId, id, dto.dueOn); }
    @Post(':userId/obligations/:obligationId/postpone') postponeObligation(@Param('userId') userId: string, @Param('obligationId') id: string, @Body() dto: PostponeObligationDto) { return this.service.postponeObligation(userId, id, dto.days); }
    @Post(':userId/loans') loan(@Param('userId') userId: string, @Body() dto: CreatePersonalLoanDto, @CurrentUser() actor: AuthUser) { return this.service.createPersonalLoan(userId, dto, actor.sub); }
    @Post(':userId/loans/:loanId/payments') loanPayment(@Param('userId') userId: string, @Param('loanId') id: string, @Body() dto: CreatePersonalLoanPaymentDto, @CurrentUser() actor: AuthUser) { return this.service.createPersonalLoanPayment(userId, id, dto, actor.sub); }
    @Post(':userId/loans/:loanId/postpone') postponeLoan(@Param('userId') userId: string, @Param('loanId') id: string, @Body() dto: PostponeObligationDto) { return this.service.postponePersonalLoan(userId, id, dto.days); }
    @Post(':userId/budgets') budget(@Param('userId') userId: string, @Body() dto: SetPersonalCategoryBudgetDto, @CurrentUser() actor: AuthUser) { return this.service.setCategoryBudget(userId, dto, actor.sub); }
    @Post(':userId/categories') category(@Param('userId') userId: string, @Body() dto: CreateCategoryDto) { return this.service.createCategory(userId, dto); }
    @Get(':userId/groups') groups(@Param('userId') userId: string) { return this.service.listGroups(userId); }
    @Post(':userId/groups') linkGroup(@Param('userId') userId: string, @Body() dto: LinkGroupDto) { return this.service.linkGroup(userId, dto); }
    @Post(':userId/groups/:groupId/unlink') unlinkGroup(@Param('userId') userId: string, @Param('groupId') groupId: string) { return this.service.unlinkGroup(userId, groupId); }
    @Post(':userId/remove') removeProfile(@Param('userId') userId: string) { return this.service.removeProfile(userId); }
}
