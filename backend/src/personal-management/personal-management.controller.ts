import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CashTransferDto, SetCashDto } from './dto/personal.dto';
import { CompletePersonalPlanDto, ConfirmObligationDto, CreateCategoryDto, CreateObligationDto, CreatePersonalLoanDto, CreatePersonalLoanPaymentDto, CreateProfileDto, CreateRecurrenceDto, CreateTransactionDto, DeactivateObligationDto, HolidayDto, LinkGroupDto, PersonalGoalDto, PersonalGoalMovementDto, PersonalPlanDto, PostponeObligationDto, ReconcileInterestDto, SetPersonalCategoryBudgetDto, UpdateInterestSettingsDto } from './dto/personal.dto';
import { PersonalManagementService } from './personal-management.service';
import { PersonalInterestService } from './personal-interest.service';
import { PersonalPlansService } from './personal-plans.service';
import { PersonalGoalsService } from './personal-goals.service';
import { PersonalOwner } from './owner-id.decorator';

// Por defecto solo el admin. Las rutas `:userId` marcadas admin+user las puede usar el propio
// usuario sobre SU gestión (`@PersonalOwner` rechaza otro id; `me` = el de la sesión).
// Habilitar/quitar la gestión, listar perfiles y editar feriados (globales) siguen siendo del admin.
@Controller('personal-management')
@Roles('admin')
export class PersonalManagementController {
    constructor(private readonly service: PersonalManagementService, private readonly interest: PersonalInterestService, private readonly plans: PersonalPlansService, private readonly goals: PersonalGoalsService) {}
    @Get() list() { return this.service.listProfiles(); }
    // Feriados bancarios: globales. Declaradas antes de ':userId' para que ese parámetro no las capture.
    @Get('interest/holidays') @Roles('admin', 'user') holidays() { return this.interest.listHolidays(); }
    @Post('interest/holidays') addHoliday(@Body() dto: HolidayDto) { return this.interest.addHoliday(dto.date, dto.name); }
    @Delete('interest/holidays/:date') removeHoliday(@Param('date') date: string) { return this.interest.removeHoliday(date); }
    @Post(':userId/profile') createProfile(@Param('userId') userId: string, @Body() dto: CreateProfileDto) { return this.service.createProfile(userId, dto); }
    @Get('me')
    @Roles('admin', 'user')
    myDashboard(@CurrentUser() actor: AuthUser, @Query('month') month?: string) { return this.service.getDashboard(actor.sub, month); }
    @Get(':userId/balance') @Roles('admin', 'user') balance(@PersonalOwner() userId: string) { return this.service.getBalance(userId); }
    @Get(':userId') @Roles('admin', 'user') dashboard(@PersonalOwner() userId: string, @Query('month') month?: string) { return this.service.getDashboard(userId, month); }
    @Post(':userId/transactions') @Roles('admin', 'user') transaction(@PersonalOwner() userId: string, @Body() dto: CreateTransactionDto, @CurrentUser() actor: AuthUser) { return this.service.createTransaction(userId, dto, actor.sub); }
    @Put(':userId/cash') @Roles('admin', 'user') setCash(@PersonalOwner() userId: string, @Body() dto: SetCashDto) { return this.service.setCash(userId, dto); }
    @Post(':userId/cash/transfers') @Roles('admin', 'user') cashTransfer(@PersonalOwner() userId: string, @Body() dto: CashTransferDto, @CurrentUser() actor: AuthUser) { return this.service.cashTransfer(userId, dto, actor.sub); }
    @Post(':userId/recurrences') @Roles('admin', 'user') recurrence(@PersonalOwner() userId: string, @Body() dto: CreateRecurrenceDto, @CurrentUser() actor: AuthUser) { return this.service.createRecurrence(userId, dto, actor.sub); }
    @Post(':userId/recurrences/:recurrenceId/deactivate') @Roles('admin', 'user') deactivateRecurrence(@PersonalOwner() userId: string, @Param('recurrenceId') id: string, @CurrentUser() actor: AuthUser) { return this.service.deactivateRecurrence(userId, id, actor.sub); }
    @Post(':userId/obligations') @Roles('admin', 'user') obligation(@PersonalOwner() userId: string, @Body() dto: CreateObligationDto, @CurrentUser() actor: AuthUser) { return this.service.createObligation(userId, dto, actor.sub); }
    @Post(':userId/obligations/:obligationId/confirm') @Roles('admin', 'user') confirmObligation(@PersonalOwner() userId: string, @Param('obligationId') id: string, @Body() dto: ConfirmObligationDto, @CurrentUser() actor: AuthUser) { return this.service.confirmObligation(userId, id, dto.dueOn, actor.sub); }
    @Post(':userId/obligations/:obligationId/deactivate') @Roles('admin', 'user') deactivateObligation(@PersonalOwner() userId: string, @Param('obligationId') id: string, @Body() dto: DeactivateObligationDto) { return this.service.deactivateObligation(userId, id, dto.dueOn); }
    @Post(':userId/obligations/:obligationId/postpone') @Roles('admin', 'user') postponeObligation(@PersonalOwner() userId: string, @Param('obligationId') id: string, @Body() dto: PostponeObligationDto) { return this.service.postponeObligation(userId, id, dto.days); }
    @Get(':userId/plans/projection') @Roles('admin', 'user') planProjection(@PersonalOwner() userId: string, @Query('until') until?: string, @Query('interest') interest?: string) {
        return this.plans.getProjection(userId, { until, withInterest: interest !== '0' });
    }
    @Post(':userId/plans') @Roles('admin', 'user') createPlan(@PersonalOwner() userId: string, @Body() dto: PersonalPlanDto, @CurrentUser() actor: AuthUser) { return this.plans.create(userId, dto, actor.sub); }
    @Put(':userId/plans/:planId') @Roles('admin', 'user') updatePlan(@PersonalOwner() userId: string, @Param('planId') id: string, @Body() dto: PersonalPlanDto, @CurrentUser() actor: AuthUser) { return this.plans.update(userId, id, dto, actor.sub); }
    @Post(':userId/plans/:planId/complete') @Roles('admin', 'user') completePlan(@PersonalOwner() userId: string, @Param('planId') id: string, @Body() dto: CompletePersonalPlanDto, @CurrentUser() actor: AuthUser) { return this.plans.complete(userId, id, dto, actor.sub); }
    @Post(':userId/plans/:planId/cancel') @Roles('admin', 'user') cancelPlan(@PersonalOwner() userId: string, @Param('planId') id: string, @CurrentUser() actor: AuthUser) { return this.plans.cancel(userId, id, actor.sub); }
    @Post(':userId/goals') @Roles('admin', 'user') createGoal(@PersonalOwner() userId: string, @Body() dto: PersonalGoalDto, @CurrentUser() actor: AuthUser) { return this.goals.create(userId, dto, actor.sub); }
    @Put(':userId/goals/:goalId') @Roles('admin', 'user') updateGoal(@PersonalOwner() userId: string, @Param('goalId') id: string, @Body() dto: PersonalGoalDto, @CurrentUser() actor: AuthUser) { return this.goals.update(userId, id, dto, actor.sub); }
    @Post(':userId/goals/:goalId/movements') @Roles('admin', 'user') moveGoal(@PersonalOwner() userId: string, @Param('goalId') id: string, @Body() dto: PersonalGoalMovementDto, @CurrentUser() actor: AuthUser) { return this.goals.move(userId, id, dto, actor.sub); }
    @Post(':userId/goals/:goalId/archive') @Roles('admin', 'user') archiveGoal(@PersonalOwner() userId: string, @Param('goalId') id: string, @CurrentUser() actor: AuthUser) { return this.goals.archive(userId, id, actor.sub); }
    @Post(':userId/loans') @Roles('admin', 'user') loan(@PersonalOwner() userId: string, @Body() dto: CreatePersonalLoanDto, @CurrentUser() actor: AuthUser) { return this.service.createPersonalLoan(userId, dto, actor.sub); }
    @Post(':userId/loans/:loanId/payments') @Roles('admin', 'user') loanPayment(@PersonalOwner() userId: string, @Param('loanId') id: string, @Body() dto: CreatePersonalLoanPaymentDto, @CurrentUser() actor: AuthUser) { return this.service.createPersonalLoanPayment(userId, id, dto, actor.sub); }
    @Post(':userId/loans/:loanId/postpone') @Roles('admin', 'user') postponeLoan(@PersonalOwner() userId: string, @Param('loanId') id: string, @Body() dto: PostponeObligationDto) { return this.service.postponePersonalLoan(userId, id, dto.days); }
    @Post(':userId/budgets') @Roles('admin', 'user') budget(@PersonalOwner() userId: string, @Body() dto: SetPersonalCategoryBudgetDto, @CurrentUser() actor: AuthUser) { return this.service.setCategoryBudget(userId, dto, actor.sub); }
    @Post(':userId/categories') @Roles('admin', 'user') category(@PersonalOwner() userId: string, @Body() dto: CreateCategoryDto) { return this.service.createCategory(userId, dto); }
    @Get(':userId/groups') @Roles('admin', 'user') groups(@PersonalOwner() userId: string) { return this.service.listGroups(userId); }
    @Post(':userId/groups') @Roles('admin', 'user') linkGroup(@PersonalOwner() userId: string, @Body() dto: LinkGroupDto) { return this.service.linkGroup(userId, dto); }
    @Post(':userId/groups/:groupId/unlink') @Roles('admin', 'user') unlinkGroup(@PersonalOwner() userId: string, @Param('groupId') groupId: string) { return this.service.unlinkGroup(userId, groupId); }
    @Get(':userId/interest') @Roles('admin', 'user') interestOverview(@PersonalOwner() userId: string) { return this.interest.getOverview(userId); }
    @Get(':userId/interest/projection') @Roles('admin', 'user') interestProjection(@PersonalOwner() userId: string, @Query('months') months?: string, @Query('monthlyDeposit') monthlyDeposit?: string) {
        const horizon = Number(months);
        const deposit = Number(monthlyDeposit);
        return this.interest.getProjection(userId, Number.isFinite(horizon) && horizon > 0 ? horizon : 12, Number.isFinite(deposit) && deposit > 0 ? Math.min(deposit, 1_000_000) : 0);
    }
    @Put(':userId/interest') @Roles('admin', 'user') updateInterest(@PersonalOwner() userId: string, @Body() dto: UpdateInterestSettingsDto, @CurrentUser() actor: AuthUser) { return this.interest.updateSettings(userId, dto, actor.sub); }
    @Post(':userId/interest/run') @Roles('admin', 'user') runInterest(@PersonalOwner() userId: string) { return this.interest.runNow(userId); }
    @Post(':userId/interest/accruals/:accrualId/reconcile') @Roles('admin', 'user') reconcileInterest(@PersonalOwner() userId: string, @Param('accrualId') id: string, @Body() dto: ReconcileInterestDto, @CurrentUser() actor: AuthUser) { return this.interest.reconcileAccrual(userId, id, dto.bankAmount, actor.sub); }
    @Post(':userId/remove') removeProfile(@Param('userId') userId: string) { return this.service.removeProfile(userId); }
}
