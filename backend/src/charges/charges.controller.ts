import { Controller, Get, Post, Body, Param, Patch, Put, Delete, Query, ForbiddenException, StreamableFile, Header, ParseUUIDPipe } from '@nestjs/common';
import { ChargesService } from './charges.service';
import { ChargesReportsService } from './charges-reports.service';
import { ChargesMigrationsService } from './charges-migrations.service';
import { ChargesSuspensionService } from './charges-suspension.service';
import { AnnualCloseoutService } from './annual-closeout.service';
import { LedgerIntegrityService } from './ledger-integrity.service';
import { FailedMonthsService } from './failed-months.service';
import { CashStatementService } from './cash-statement.service';
import { AdminFeePayoutService } from './admin-fee-payout.service';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CreateBulkChargesDto, BatchPayDto, DeleteVoucherReasonDto, UpdateDueDateByPeriodDto, SettleMemberSavingsDto, DeletePendingFeesDto, RecordCloseoutPayoutDto, CloseoutFundDebitDto, ReverseCloseoutPayoutDto, UploadCloseoutProofDto, CreateInterestSimulationAdjustmentDto, SetCloseoutAgasajoDto, SetCloseoutRewardsDto, SetCloseoutCoverageDto, SetFailedMonthsLimitDto, SetAdminFeePayoutDto, SetSomaFinesDto, ReverseAdminFeePayoutDto, RegisterVoluntarySavingsDto, PayWithSavingsDto } from './dto/charges.dto';
import { VoluntarySavingsService } from './voluntary-savings.service';
import { SomaFinesService } from './soma-fines.service';
import { DatabaseService } from '../database.service';
import { assertCanReadMemberAccount, memberAccountId } from '../common/member-account';
import { GroupAdmin, entityBody, entityParam, groupBody, groupParam } from '../common/group-admin/group-admin.decorator';

@Controller('charges')
export class ChargesController {
    constructor(
        private readonly chargesService: ChargesService,
        private readonly reportsService: ChargesReportsService,
        private readonly migrationsService: ChargesMigrationsService,
        private readonly suspensionService: ChargesSuspensionService,
        private readonly closeoutService: AnnualCloseoutService,
        private readonly ledgerIntegrity: LedgerIntegrityService,
        private readonly failedMonths: FailedMonthsService,
        private readonly cashStatement: CashStatementService,
        private readonly adminFeePayouts: AdminFeePayoutService,
        private readonly voluntarySavings: VoluntarySavingsService,
        private readonly somaFines: SomaFinesService,
        private readonly db: DatabaseService,
    ) { }

    @Public()
    @Get('ping')
    ping() {
        return { message: 'pong', timestamp: new Date() };
    }

    // Misma verificación que corre cada noche a las 02:30 (solo lectura, no corrige nada).
    @Roles('admin')
    @Get('integrity-check')
    integrityCheck() {
        return this.ledgerIntegrity.check();
    }

    @Roles('admin')
    @Post('bulk')
    createBulkCharges(@Body() body: CreateBulkChargesDto) {
        return this.chargesService.createBulkCharges(body.charges);
    }

    @Roles('admin')
    @GroupAdmin('write', entityBody('charge', 'charges', { many: true, field: 'id' }), groupBody('groupId', true), entityBody('intake', 'intakeId', { optional: true }))
    @Post('batch-pay')
    async batchPay(@Body() body: BatchPayDto) {
        return await this.chargesService.processBatchPayment(body);
    }

    @Roles('admin')
    @Post('migrate-voucher-url')
    async migrateVoucherUrl() {
        return this.migrationsService.migrateToMultiVouchers();
    }

    // Fase 4 del plan "Valores Independientes" -- migración retroactiva de un-shot,
    // no expuesta en el frontend. dryRun=true (default) solo reporta sin comprometer nada.
    @Roles('admin')
    @Post('group/:groupId/migrate-loan-split')
    async migrateLoanPaymentSplit(
        @Param('groupId') groupId: string,
        @Query('dryRun') dryRun?: string,
    ) {
        return this.migrationsService.migrateLoanPaymentSplit(groupId, dryRun !== 'false');
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId')
    getChargesByGroup(@Param('groupId') groupId: string) {
        return this.reportsService.getChargesByGroup(groupId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/member/:userId/report')
    getMemberReport(@Param('groupId') groupId: string, @Param('userId') userId: string) {
        return this.reportsService.getMemberReport(groupId, userId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/collections/:month')
    getMonthlyCollections(@Param('groupId') groupId: string, @Param('month') month: string) {
        return this.reportsService.getMonthlyCollections(groupId, month);
    }

    /** Estado de cuenta de la caja del año: cada entrada y salida con el saldo que dejó. */
    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/cash-statement/:year')
    getCashStatement(@Param('groupId') groupId: string, @Param('year') year: string) {
        return this.cashStatement.getYear(groupId, Number(year));
    }

    /** Multas al Fondo SOMA: estado de la opción y multas cobradas (docs/multas-al-fondo-soma.md). */
    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/soma-fines')
    getSomaFines(@Param('groupId', ParseUUIDPipe) groupId: string) {
        return this.somaFines.overview(groupId);
    }

    @Roles('admin')
    @Put('group/:groupId/soma-fines')
    setSomaFines(@Param('groupId', ParseUUIDPipe) groupId: string, @Body() dto: SetSomaFinesDto, @CurrentUser() user: AuthUser) {
        return this.somaFines.setConfig(groupId, dto.enabled, user?.sub);
    }

    /** Pago de la gestión al administrador: configuración y liquidaciones (docs/pago-de-gestion.md). */
    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/admin-fee-payouts')
    getAdminFeePayouts(@Param('groupId') groupId: string) {
        return this.adminFeePayouts.overview(groupId);
    }

    /** Ahorro voluntario de diciembre: cubre lo que el socio debe y guarda lo que sobra (Revisar Pagos). */
    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityBody('intake', 'intakeId', { optional: true }))
    @Post('group/:groupId/voluntary-savings')
    registerVoluntarySavings(@Param('groupId') groupId: string, @Body() dto: RegisterVoluntarySavingsDto) {
        return this.voluntarySavings.register(groupId, { ...dto, paidAt: new Date(dto.paidAt) });
    }

    @Roles('admin')
    @Put('group/:groupId/admin-fee-payouts/config')
    setAdminFeePayoutConfig(@Param('groupId') groupId: string, @Body() dto: SetAdminFeePayoutDto, @CurrentUser() user: AuthUser) {
        return this.adminFeePayouts.setConfig(groupId, dto, user?.sub);
    }

    /** Liquida ya lo que esté vencido (lo mismo que hace el corte automático). */
    @Roles('admin')
    @Post('group/:groupId/admin-fee-payouts/run')
    runAdminFeePayouts(@Param('groupId') groupId: string, @CurrentUser() user: AuthUser) {
        return this.adminFeePayouts.runGroup(groupId, new Date(), user?.sub || 'admin');
    }

    @Roles('admin')
    @Post('group/:groupId/admin-fee-payouts/:payoutId/reverse')
    reverseAdminFeePayout(@Param('groupId') groupId: string, @Param('payoutId') payoutId: string, @Body() dto: ReverseAdminFeePayoutDto, @CurrentUser() user: AuthUser) {
        return this.adminFeePayouts.reverse(groupId, payoutId, dto.reason, user?.sub || 'admin');
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/metrics/:month')
    getMonthlyMetrics(@Param('groupId') groupId: string, @Param('month') month: string) {
        return this.reportsService.getMonthlyMetrics(groupId, month);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/distribution/:year')
    getInterestDistribution(@Param('groupId') groupId: string, @Param('year') year: string) {
        return this.reportsService.getInterestDistribution(groupId, Number(year));
    }

    /** Meses fallados del propio socio (docs/meses-fallados.md). El socio sale del JWT. */
    @Roles('user')
    @Get('failed-months/mine/group/:group')
    async getMyFailedMonths(@Param('group') group: string, @CurrentUser() user: AuthUser, @Query('cuenta') account?: string) {
        return this.failedMonths.getMine(await memberAccountId(this.db, user, account), group);
    }

    /** Meses fallados de todos los socios del grupo: quién llegó al límite (para suspender). */
    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/failed-months')
    getGroupFailedMonths(@Param('groupId') groupId: string) {
        return this.failedMonths.getGroupFailures(groupId);
    }

    /** Cuántos meses fallados llevan a "para suspender" (0 = sin control). */
    @Roles('admin')
    @Put('group/:groupId/failed-months/limit')
    setFailedMonthsLimit(@Param('groupId') groupId: string, @Body() dto: SetFailedMonthsLimitDto, @CurrentUser() user: AuthUser) {
        return this.failedMonths.setLimit(groupId, dto.limit, user.sub);
    }

    /** El cierre propio del socio (después de aprobar). El socio sale del JWT, nunca de la URL. */
    @Roles('user')
    @Get('closeout/mine/group/:group')
    async getMyCloseout(@Param('group') group: string, @CurrentUser() user: AuthUser, @Query('cuenta') account?: string) {
        return this.closeoutService.getMineBySlugOrId(await memberAccountId(this.db, user, account), group);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/closeout/:year')
    getAnnualCloseout(@Param('groupId') groupId: string, @Param('year') year: string) {
        return this.closeoutService.getPreview(groupId, Number(year));
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Patch('group/:groupId/closeout/:year/agasajo')
    setCloseoutAgasajo(@Param('groupId') groupId: string, @Param('year') year: string, @Body() body: SetCloseoutAgasajoDto, @CurrentUser() actor: AuthUser) {
        return this.closeoutService.setAgasajoMode(groupId, Number(year), body.mode, body.userIds, actor.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Put('group/:groupId/closeout/:year/rewards')
    setCloseoutRewards(@Param('groupId') groupId: string, @Param('year') year: string, @Body() body: SetCloseoutRewardsDto, @CurrentUser() actor: AuthUser) {
        return this.closeoutService.setRewards(groupId, Number(year), body, actor.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Put('group/:groupId/closeout/:year/coverage')
    setCloseoutCoverage(@Param('groupId') groupId: string, @Param('year') year: string, @Body() body: SetCloseoutCoverageDto, @CurrentUser() actor: AuthUser) {
        return this.closeoutService.setLossCoverage(groupId, Number(year), body, actor.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Post('group/:groupId/closeout/:year/freeze')
    freezeAnnualCloseout(@Param('groupId') groupId: string, @Param('year') year: string, @CurrentUser() actor: AuthUser) {
        return this.closeoutService.freeze(groupId, Number(year), actor.sub);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Post('group/:groupId/closeout/:year/payouts/preview')
    previewAnnualPayoutMessage(@Param('groupId') groupId: string, @Param('year') year: string, @Body() body: RecordCloseoutPayoutDto) {
        return this.closeoutService.previewPayoutMessage(groupId, Number(year), body);
    }

    // Fondo del cierre (docs/fondo-del-cierre.md): valores que se pueden pagar con él y el descuento.
    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/closeout/:year/fund/charges/:userId')
    getCloseoutFundCharges(@Param('groupId') groupId: string, @Param('year') year: string, @Param('userId', ParseUUIDPipe) userId: string) {
        return this.closeoutService.fundCharges(groupId, Number(year), userId);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Post('group/:groupId/closeout/:year/fund/debits')
    debitCloseoutFund(@Param('groupId') groupId: string, @Param('year') year: string, @Body() body: CloseoutFundDebitDto, @CurrentUser() actor: AuthUser) {
        return this.closeoutService.fundDebit(groupId, Number(year), body, actor.sub);
    }

    // Avisos de un descuento del fondo del cierre ya hecho (sin duplicar; docs/fondo-del-cierre.md).
    // Solo el administrador: el de grupo no manda envíos a mano (group-admin-routes.spec).
    @Roles('admin')
    @Post('group/:groupId/closeout/:year/fund/debits/:payoutId/notify')
    notifyCloseoutFundDebit(@Param('groupId') groupId: string, @Param('year') year: string, @Param('payoutId', ParseUUIDPipe) payoutId: string) {
        return this.closeoutService.notifyFundDebit(groupId, Number(year), payoutId);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Post('group/:groupId/closeout/:year/payouts')
    recordAnnualPayout(@Param('groupId') groupId: string, @Param('year') year: string, @Body() body: RecordCloseoutPayoutDto, @CurrentUser() actor: AuthUser) {
        return this.closeoutService.recordPayout(groupId, Number(year), body, actor.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Post('group/:groupId/closeout/:year/proofs')
    uploadAnnualPayoutProof(@Param('groupId') groupId: string, @Param('year') year: string, @Body() body: UploadCloseoutProofDto, @CurrentUser() actor: AuthUser) {
        return this.closeoutService.uploadProof(groupId, Number(year), body, actor.sub);
    }

    @Roles('admin')
    @Header('Cache-Control', 'private, no-store')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/closeout/:year/payouts/:payoutId/proof')
    async getAnnualPayoutProof(@Param('groupId') groupId: string, @Param('year') year: string, @Param('payoutId') payoutId: string) {
        const proof = await this.closeoutService.getPayoutProof(groupId, Number(year), payoutId);
        return new StreamableFile(proof.content, {
            type: proof.mime_type,
            disposition: `inline; filename="${proof.file_name.replace(/[^\x20-\x7E]|["\\]/g, '_')}"`,
        });
    }

    @Roles('admin')
    @Post('group/:groupId/closeout/:year/payouts/:payoutId/retry-notification')
    retryAnnualPayoutNotification(@Param('groupId') groupId: string, @Param('year') year: string, @Param('payoutId') payoutId: string) {
        return this.closeoutService.retryPayoutNotification(groupId, Number(year), payoutId);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Post('group/:groupId/closeout/:year/payouts/:payoutId/reverse')
    reverseAnnualPayout(@Param('groupId') groupId: string, @Param('year') year: string, @Param('payoutId') payoutId: string, @Body() body: ReverseCloseoutPayoutDto, @CurrentUser() actor: AuthUser) {
        return this.closeoutService.reversePayout(groupId, Number(year), payoutId, body.reason, body.cashRestored, actor.sub);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/interest-adjustments')
    getInterestSimulationAdjustments(@Param('groupId') groupId: string, @Query('year') year?: string) {
        return this.reportsService.getInterestSimulationAdjustments(groupId, year ? Number(year) : undefined);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Post('group/:groupId/interest-adjustments')
    createInterestSimulationAdjustment(@Param('groupId') groupId: string, @Body() body: CreateInterestSimulationAdjustmentDto, @CurrentUser() currentUser: AuthUser) {
        return this.reportsService.createInterestSimulationAdjustment(groupId, body, currentUser.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'))
    @Delete('group/:groupId/interest-adjustments/:id')
    deleteInterestSimulationAdjustment(@Param('groupId') groupId: string, @Param('id') id: string) {
        return this.reportsService.deleteInterestSimulationAdjustment(groupId, id);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/global-collections')
    getGlobalCollections(@Param('groupId') groupId: string) {
        return this.reportsService.getGlobalCollections(groupId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/vouchers')
    getVouchersByGroup(@Param('groupId') groupId: string, @Query('period') period?: string) {
        return this.reportsService.getVouchersByGroup(groupId, period);
    }

    @Roles('admin', 'user')
    @Get('user/:userId')
    getChargesByUser(@Param('userId') userId: string, @CurrentUser() currentUser: AuthUser) {
        this.assertSelfOrAdmin(userId, currentUser);
        return this.reportsService.getChargesByUser(userId);
    }

    @Roles('admin', 'user')
    @Get('user/:userId/group/:groupId')
    async getChargesByUserInGroup(@Param('userId') userId: string, @Param('groupId') groupId: string, @CurrentUser() currentUser: AuthUser) {
        // El dueño de una cuenta adicional también la ve (docs/cuenta-adicional.md).
        await assertCanReadMemberAccount(this.db, currentUser, userId);
        return this.reportsService.getChargesByUserInGroup(userId, groupId);
    }

    @Roles('admin')
    @Delete(':id')
    deleteCharge(@Param('id') id: string) {
        return this.chargesService.deleteCharge(id);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('voucher', 'id'))
    @Delete('voucher/:id')
    deleteVoucherById(
        @Param('id') id: string,
        @Body() body: DeleteVoucherReasonDto,
        @CurrentUser() currentUser: AuthUser,
    ) {
        return this.chargesService.deleteVoucherById(id, body?.reason, currentUser.sub);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('charge', 'id'))
    @Delete(':id/revert')
    revertCharge(@Param('id') id: string) {
        return this.chargesService.revertVoucherByChargeId(id);
    }

    // Solo admin: un socio podía leer el comprobante (cuentas, titulares, texto OCR) de
    // cualquier cargo con solo conocer su id. Solo lo usa el panel.
    @Roles('admin')
    @GroupAdmin('read', entityParam('charge', 'id'))
    @Get(':id/vouchers')
    getVouchersByCharge(@Param('id') id: string) {
        return this.chargesService.getVouchersByCharge(id);
    }

    @Roles('admin')
    @Delete('group/:groupId/period/:period')
    deleteMonthlyCharges(
        @Param('groupId') groupId: string,
        @Param('period') period: string,
        @Query('types') types?: string,
    ) {
        const list = types?.split(',').map((t) => t.trim()).filter(Boolean);
        return this.chargesService.deleteMonthlyCharges(groupId, period, list);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityBody('charge', 'chargeIds', { many: true, optional: true }))
    @Delete('group/:groupId/member/:userId/pending-fees')
    deletePendingFeesForMember(
        @Param('groupId') groupId: string,
        @Param('userId') userId: string,
        @Body() body: DeletePendingFeesDto,
        @CurrentUser() currentUser: AuthUser,
    ) {
        return this.suspensionService.deletePendingFeesForMember(groupId, userId, body.chargeIds, currentUser.sub, body.asOfDate);
    }

    // Único endpoint de liquidación (Nivel 2): linkedUserIds opcional generaliza el caso
    // individual ([]/omitido -> familia por defecto) y el cruce libre entre cualquier
    // combinación de socios del grupo -- ya no hace falta un endpoint "-family-" aparte.
    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityBody('charge', 'chargeIds', { many: true, optional: true }))
    @Post('group/:groupId/member/:userId/settle-savings')
    settleMemberSavings(
        @Param('groupId') groupId: string,
        @Param('userId') userId: string,
        @Body() body: SettleMemberSavingsDto,
        @CurrentUser() currentUser: AuthUser,
    ) {
        return this.suspensionService.settleMemberSavings(groupId, userId, body.asOfDate, currentUser.sub, body.chargeIds, body.linkedUserIds);
    }

    // «Pagar con ahorro» desde el panel de pago (docs/pagar-con-ahorro.md): solo desde diciembre.
    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/pay-with-savings/status')
    async payWithSavingsStatus(@Param('groupId', ParseUUIDPipe) groupId: string) {
        const blocker = await this.suspensionService.payWithSavingsBlocker(groupId);
        return { allowed: blocker === null, reason: blocker };
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityBody('charge', 'chargeIds', { many: true, optional: true }))
    @Post('group/:groupId/member/:userId/pay-with-savings')
    payWithSavings(
        @Param('groupId', ParseUUIDPipe) groupId: string,
        @Param('userId', ParseUUIDPipe) userId: string,
        @Body() body: PayWithSavingsDto,
        @CurrentUser() currentUser: AuthUser,
    ) {
        return this.suspensionService.payWithSavings(groupId, userId, body, currentUser.sub);
    }

    // Vuelve a mandar (sin duplicar) los avisos de un pago con ahorro ya hecho.
    @Roles('admin')
    @Post('actions/:actionId/notify-savings-payment')
    notifySavingsPayment(@Param('actionId', ParseUUIDPipe) actionId: string) {
        return this.suspensionService.notifySavingsPayment(actionId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('group/:groupId/member/:userId/actions')
    getMemberActionLog(@Param('groupId') groupId: string, @Param('userId') userId: string) {
        return this.suspensionService.getMemberActionLog(groupId, userId);
    }

    // Se dispara automáticamente al suspender (GroupsService.setMemberSuspension),
    // pero también expuesto aparte para reenviar a mano -- ej. miembros suspendidos
    // antes de que existiera este envío automático.
    @Roles('admin')
    @Post('group/:groupId/member/:userId/send-closure-report')
    sendClosureReport(@Param('groupId') groupId: string, @Param('userId') userId: string) {
        return this.chargesService.sendClosureReport(groupId, userId);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('groupId'), entityParam('memberAction', 'actionId'))
    @Post('group/:groupId/member/:userId/actions/:actionId/undo')
    undoMemberAction(
        @Param('actionId') actionId: string,
        @CurrentUser() currentUser: AuthUser,
    ) {
        return this.suspensionService.undoMemberAction(actionId, currentUser.sub);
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

    private assertSelfOrAdmin(targetUserId: string, currentUser: AuthUser) {
        if (currentUser.role !== 'admin' && currentUser.sub !== targetUserId) {
            throw new ForbiddenException('No puedes acceder a los datos de otro usuario');
        }
    }
}
