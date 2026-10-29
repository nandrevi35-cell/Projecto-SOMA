import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CompletePersonalPlanDto, ConfirmObligationDto, CreateCategoryDto, CreateObligationDto, CreatePersonalLoanDto, CreatePersonalLoanPaymentDto, CreateProfileDto, CreateRecurrenceDto, CreateTransactionDto, DeactivateObligationDto, HolidayDto, LinkGroupDto, PersonalPlanDto, PostponeObligationDto, ReconcileInterestDto, SetPersonalCategoryBudgetDto, UpdateInterestSettingsDto } from './dto/personal.dto';
import { PersonalManagementService } from './personal-management.service';
import { PersonalInterestService } from './personal-interest.service';
import { PersonalPlansService } from './personal-plans.service';

@Controller('personal-management')
@Roles('admin')
export class PersonalManagementController {
    constructor(private readonly service: PersonalManagementService, private readonly interest: PersonalInterestService, private readonly plans: PersonalPlansService) {}
    @Get() list() { return this.service.listProfiles(); }
    // Feriados bancarios: globales. Declaradas antes de ':userId' para que ese parámetro no las capture.
    @Get('interest/holidays') holidays() { return this.interest.listHolidays(); }
    @Post('interest/holidays') addHoliday(@Body() dto: HolidayDto) { return this.interest.addHoliday(dto.date, dto.name); }
    @Delete('interest/holidays/:date') removeHoliday(@Param('date') date: string) { return this.interest.removeHoliday(date); }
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
    @Get(':userId/plans/projection') planProjection(@Param('userId') userId: string, @Query('until') until?: string, @Query('interest') interest?: string) {
        return this.plans.getProjection(userId, { until, withInterest: interest !== '0' });
    }
    @Post(':userId/plans') createPlan(@Param('userId') userId: string, @Body() dto: PersonalPlanDto, @CurrentUser() actor: AuthUser) { return this.plans.create(userId, dto, actor.sub); }
    @Put(':userId/plans/:planId') updatePlan(@Param('userId') userId: string, @Param('planId') id: string, @Body() dto: PersonalPlanDto, @CurrentUser() actor: AuthUser) { return this.plans.update(userId, id, dto, actor.sub); }
    @Post(':userId/plans/:planId/complete') completePlan(@Param('userId') userId: string, @Param('planId') id: string, @Body() dto: CompletePersonalPlanDto, @CurrentUser() actor: AuthUser) { return this.plans.complete(userId, id, dto, actor.sub); }
    @Post(':userId/plans/:planId/cancel') cancelPlan(@Param('userId') userId: string, @Param('planId') id: string, @CurrentUser() actor: AuthUser) { return this.plans.cancel(userId, id, actor.sub); }
    @Post(':userId/loans') loan(@Param('userId') userId: string, @Body() dto: CreatePersonalLoanDto, @CurrentUser() actor: AuthUser) { return this.service.createPersonalLoan(userId, dto, actor.sub); }
    @Post(':userId/loans/:loanId/payments') loanPayment(@Param('userId') userId: string, @Param('loanId') id: string, @Body() dto: CreatePersonalLoanPaymentDto, @CurrentUser() actor: AuthUser) { return this.service.createPersonalLoanPayment(userId, id, dto, actor.sub); }
    @Post(':userId/loans/:loanId/postpone') postponeLoan(@Param('userId') userId: string, @Param('loanId') id: string, @Body() dto: PostponeObligationDto) { return this.service.postponePersonalLoan(userId, id, dto.days); }
    @Post(':userId/budgets') budget(@Param('userId') userId: string, @Body() dto: SetPersonalCategoryBudgetDto, @CurrentUser() actor: AuthUser) { return this.service.setCategoryBudget(userId, dto, actor.sub); }
    @Post(':userId/categories') category(@Param('userId') userId: string, @Body() dto: CreateCategoryDto) { return this.service.createCategory(userId, dto); }
    @Get(':userId/groups') groups(@Param('userId') userId: string) { return this.service.listGroups(userId); }
    @Post(':userId/groups') linkGroup(@Param('userId') userId: string, @Body() dto: LinkGroupDto) { return this.service.linkGroup(userId, dto); }
    @Post(':userId/groups/:groupId/unlink') unlinkGroup(@Param('userId') userId: string, @Param('groupId') groupId: string) { return this.service.unlinkGroup(userId, groupId); }
    @Get(':userId/interest') interestOverview(@Param('userId') userId: string) { return this.interest.getOverview(userId); }
    @Get(':userId/interest/projection') interestProjection(@Param('userId') userId: string, @Query('months') months?: string, @Query('monthlyDeposit') monthlyDeposit?: string) {
        const horizon = Number(months);
        const deposit = Number(monthlyDeposit);
        return this.interest.getProjection(userId, Number.isFinite(horizon) && horizon > 0 ? horizon : 12, Number.isFinite(deposit) && deposit > 0 ? Math.min(deposit, 1_000_000) : 0);
    }
    @Put(':userId/interest') updateInterest(@Param('userId') userId: string, @Body() dto: UpdateInterestSettingsDto, @CurrentUser() actor: AuthUser) { return this.interest.updateSettings(userId, dto, actor.sub); }
    @Post(':userId/interest/run') runInterest(@Param('userId') userId: string) { return this.interest.runNow(userId); }
    @Post(':userId/interest/accruals/:accrualId/reconcile') reconcileInterest(@Param('userId') userId: string, @Param('accrualId') id: string, @Body() dto: ReconcileInterestDto, @CurrentUser() actor: AuthUser) { return this.interest.reconcileAccrual(userId, id, dto.bankAmount, actor.sub); }
    @Post(':userId/remove') removeProfile(@Param('userId') userId: string) { return this.service.removeProfile(userId); }
}
