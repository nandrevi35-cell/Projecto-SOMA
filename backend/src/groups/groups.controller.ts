import { AnnualPolicyDto } from './dto/annual-policy.dto';
import { SetCapitalBooksDto } from './dto/capital-books.dto';
import { Controller, Get, Post, Body, Param, Query, Delete, Put, ForbiddenException, Header, StreamableFile, ParseUUIDPipe, Patch } from '@nestjs/common';
import { GroupsService } from './groups.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CreateGroupDto, AddMembersDto, AssignFamilyHeadDto, SetNotificationModeDto, SetGroupAdminDto, SetMemberSuspensionDto, GenerateFeesDto, GenerateConfiguredFeesDto, CreateCycleChargesDto, ReceiptAutomationDto, AddLiquidityMovementDto, PayLiquidityMovementDto, PayLiquidityMovementsDto, PayLiquidityWithSavingsDto, SetSomaMemberDto, AssignMemberChargesDto, SetGroupWelcomeDto, SetWelcomeDocumentDto, ExtraAccountNameDto } from './dto/groups.dto';
import { GroupWelcomeService } from '../charges/group-welcome.service';
import { LiquiditySavingsService } from './liquidity-savings.service';
import { GroupAdmin, entityBody, entityParam, groupParam } from '../common/group-admin/group-admin.decorator';

@Controller('groups')
export class GroupsController {
    constructor(
        private readonly groupsService: GroupsService,
        private readonly groupWelcome: GroupWelcomeService,
        private readonly liquiditySavings: LiquiditySavingsService,
    ) { }

    @Roles('admin')
    @Get()
    getAllGroups() {
        return this.groupsService.getAllGroups();
    }

    @Roles('admin')
    @Post()
    createGroup(@Body() body: CreateGroupDto) {
        return this.groupsService.createGroup(body.name, body.members, body.icon, body.cycleYear);
    }

    @Roles('admin')
    @Post(':id/members')
    addMembers(@Param('id') id: string, @Body() body: AddMembersDto) {
        return this.groupsService.addMembers(id, body.members);
    }

    // Solo admin: devuelve datos de TODOS los miembros. El socio usa las rutas acotadas a él
    // (member-view, charges/user/..., loans/user/...). Antes aceptaba 'user' y cualquier socio
    // con sesión podía leerlo a través de los proxies /api/admin/*.
    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id')
    getGroup(@Param('id') id: string) {
        return this.groupsService.getGroup(id);
    }

    @Roles('admin')
    @Delete(':id/members/:userId')
    removeMember(@Param('id') groupId: string, @Param('userId') userId: string) {
        return this.groupsService.removeMember(groupId, userId);
    }

    @Roles('admin')
    @Delete(':id')
    deleteGroup(@Param('id') id: string) {
        return this.groupsService.deleteGroup(id);
    }

    @Roles('admin', 'user')
    @Get('user/:userId')
    getUserGroups(@Param('userId') userId: string, @CurrentUser() currentUser: AuthUser) {
        this.assertSelfOrAdmin(userId, currentUser);
        return this.groupsService.getUserGroups(userId);
    }

    // Vista de grupo acotada al miembro: roster saneado (sin PII de terceros) + config.
    // Solo miembros del grupo (o admin) pueden consultarlo.
    @Roles('admin', 'user')
    @Get(':id/member-view')
    async getGroupMemberView(@Param('id') id: string, @CurrentUser() currentUser: AuthUser) {
        if (currentUser.role !== 'admin') {
            const isMember = await this.groupsService.isGroupMember(id, currentUser.sub);
            if (!isMember) throw new ForbiddenException('No perteneces a este grupo');
        }
        const group = await this.groupsService.getGroupForMember(id);
        if (!group) throw new ForbiddenException('Grupo no encontrado');
        // Sus cuentas adicionales en este grupo (docs/cuenta-adicional.md): las ve desde su panel.
        const extraAccounts = currentUser.role === 'admin' ? [] : await this.groupsService.listOwnExtraAccounts(id, currentUser.sub);
        return { ...group, extraAccounts };
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/receipt-automation')
    getReceiptAutomation(@Param('id') id: string) {
        return this.groupsService.getReceiptAutomation(id);
    }

    @Roles('admin')
    @Post(':id/receipt-automation')
    updateReceiptAutomation(@Param('id') id: string, @Body() body: ReceiptAutomationDto, @CurrentUser() user: AuthUser) {
        return this.groupsService.updateReceiptAutomation(id, body, user.sub);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/config-history')
    getConfigHistory(@Param('id') id: string) {
        return this.groupsService.getConfigurationHistory(id);
    }

    @Roles('admin')
    @Put(':id/capital-books')
    setCapitalBooks(@Param('id') id: string, @Body() body: SetCapitalBooksDto, @CurrentUser() user: AuthUser) {
        return this.groupsService.setCapitalBooks(id, body.enabled, user.sub);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/annual-policy')
    getAnnualPolicy(@Param('id') id: string) {
        return this.groupsService.getAnnualPolicy(id);
    }

    @Roles('admin')
    @Post(':id/annual-policy')
    updateAnnualPolicy(@Param('id') id: string, @Body() body: AnnualPolicyDto, @CurrentUser() user: AuthUser) {
        return this.groupsService.updateAnnualPolicy(id, body, user.sub);
    }

    // El servicio valida los importes, días, periodicidad y tipos de multa del JSONB.
    @Roles('admin')
    @Post(':id/config')
    updateConfig(@Param('id') id: string, @Body() body: Record<string, unknown>, @CurrentUser() user: AuthUser) {
        return this.groupsService.updateGroupConfig(id, body, user.sub);
    }

    @Roles('admin')
    @Post(':id/members/:userId/family-head')
    assignFamilyHead(
        @Param('id') groupId: string,
        @Param('userId') userId: string,
        @Body() body: AssignFamilyHeadDto
    ) {
        return this.groupsService.assignFamilyHead(groupId, userId, body.headId);
    }

    // SOMA como socio ahorrador: lo agrega al grupo con su responsable, o cambia de
    // responsable si ya está (docs/soma-socio.md).
    @Roles('admin')
    @Post(':id/soma-member')
    setSomaMember(@Param('id') groupId: string, @Body() body: SetSomaMemberDto) {
        return this.groupsService.setSomaMember(groupId, body.responsibleId);
    }

    // Cuenta adicional de un socio: una cuenta más sin un segundo registro (docs/cuenta-adicional.md).
    @Roles('admin')
    @Post(':id/members/:userId/extra-account')
    createExtraAccount(@Param('id') groupId: string, @Param('userId', ParseUUIDPipe) userId: string, @Body() body: ExtraAccountNameDto) {
        return this.groupsService.createExtraAccount(groupId, userId, body?.name);
    }

    // Nombre de la cuenta adicional («Cuenta Mateo»); vacío = vuelve a su número.
    @Roles('admin')
    @Patch(':id/extra-accounts/:accountId')
    renameExtraAccount(@Param('id') groupId: string, @Param('accountId', ParseUUIDPipe) accountId: string, @Body() body: ExtraAccountNameDto) {
        return this.groupsService.renameExtraAccount(groupId, accountId, body?.name);
    }

    // Bienvenida al ciclo por WhatsApp (docs/arranque-ciclo-2027.md).
    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/welcome')
    getWelcome(@Param('id') groupId: string) {
        return this.groupWelcome.getStatus(groupId);
    }

    @Roles('admin')
    @Put(':id/welcome')
    setWelcome(@Param('id') groupId: string, @Body() body: SetGroupWelcomeDto, @CurrentUser() user: AuthUser) {
        return this.groupWelcome.setEnabled(groupId, body.enabled, user?.sub);
    }

    // El PDF del ciclo (ficha y reglamento) que sale con la bienvenida, justo después del texto.
    @Roles('admin')
    @Put(':id/welcome/document')
    setWelcomeDocument(@Param('id') groupId: string, @Body() body: SetWelcomeDocumentDto, @CurrentUser() user: AuthUser) {
        return this.groupWelcome.setDocument(groupId, body, user?.sub);
    }

    @Roles('admin')
    @Delete(':id/welcome/document')
    removeWelcomeDocument(@Param('id') groupId: string) {
        return this.groupWelcome.removeDocument(groupId);
    }

    @Roles('admin')
    @Header('Cache-Control', 'private, no-store')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/welcome/document')
    async getWelcomeDocument(@Param('id') groupId: string) {
        const document = await this.groupWelcome.getDocument(groupId);
        return new StreamableFile(document.content, {
            type: 'application/pdf',
            disposition: `inline; filename="${document.fileName.replace(/[^\x20-\x7E]|["\\]/g, '_')}"`,
        });
    }

    // Cuotas para un socio que entra con el ciclo en marcha: se copian de los demás socios.
    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/members/:userId/charges')
    getMemberChargeTemplate(@Param('id') groupId: string, @Param('userId') userId: string) {
        return this.groupsService.getMemberChargeTemplate(groupId, userId);
    }

    @Roles('admin')
    @Post(':id/members/:userId/charges')
    async assignMemberCharges(@Param('id') groupId: string, @Param('userId') userId: string, @Body() body: AssignMemberChargesDto) {
        const result = await this.groupsService.assignMemberCharges(groupId, userId, body.items);
        // Si la bienvenida ya está saliendo, el socio nuevo la recibe ahora (después del COMMIT).
        const welcome = await this.groupWelcome.sendForGroup(groupId, new Date(), userId)
            .catch(() => ({ sent: 0 }));
        return { ...result, welcomeSent: welcome.sent > 0 };
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/whatsapp-chat')
    getWhatsappChat(@Param('id') groupId: string) {
        return this.groupsService.getWhatsappChat(groupId);
    }

    @Roles('admin')
    @Delete(':id/whatsapp-chat')
    unlinkWhatsappChat(@Param('id') groupId: string) {
        return this.groupsService.unlinkWhatsappChat(groupId);
    }

    @Roles('admin')
    @Post(':id/members/:userId/notification-mode')
    setNotificationMode(
        @Param('id') groupId: string,
        @Param('userId') userId: string,
        @Body() body: SetNotificationModeDto
    ) {
        return this.groupsService.setNotificationMode(groupId, userId, body.mode);
    }

    // "Administrador del grupo" (Fase 8C): un miembro marcado así recibe por WhatsApp
    // las alertas de casos dudosos que el sistema automático no puede resolver solo.
    @Roles('admin')
    @Post(':id/members/:userId/group-admin')
    setGroupAdmin(
        @Param('id') groupId: string,
        @Param('userId') userId: string,
        @Body() body: SetGroupAdminDto
    ) {
        return this.groupsService.setGroupAdmin(groupId, userId, body.isGroupAdmin);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('id'))
    @Post(':id/members/:userId/suspension')
    setMemberSuspension(
        @Param('id') groupId: string,
        @Param('userId') userId: string,
        @Body() body: SetMemberSuspensionDto
    ) {
        return this.groupsService.setMemberSuspension(groupId, userId, body.suspended, body.reason);
    }

    @Roles('admin')
    @Post(':id/configured-fees')
    generateConfiguredFees(@Param('id') id: string, @Body() body: GenerateConfiguredFeesDto) {
        return this.groupsService.generateConfiguredFees(id, body);
    }

    @Roles('admin')
    @Post(':id/cycle-charges')
    createCycleCharges(@Param('id') id: string, @Body() body: CreateCycleChargesDto) {
        return this.groupsService.createCycleCharges(id, body);
    }

    @Roles('admin')
    @Post(':id/fees')
    generateFees(@Param('id') id: string, @Body() body: GenerateFeesDto) {
        return this.groupsService.generateFees(id, body);
    }

    // Solo admin: devuelve datos de TODOS los miembros. El socio usa las rutas acotadas a él
    // (member-view, charges/user/..., loans/user/...). Antes aceptaba 'user' y cualquier socio
    // con sesión podía leerlo a través de los proxies /api/admin/*.
    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/fees')
    getGroupFees(@Param('id') slugOrId: string) {
        return this.groupsService.getGroupFees(slugOrId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/liquidity/movements')
    getLiquidityMovements(@Param('id') id: string, @Query('period') period?: string) {
        return this.groupsService.getLiquidityMovements(id, period);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('id'))
    @Post(':id/liquidity/movements')
    addLiquidityMovement(@Param('id') id: string, @Body() body: AddLiquidityMovementDto) {
        return this.groupsService.addLiquidityMovement(id, body);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('liquidityMovement', 'id'))
    @Delete('liquidity/movements/:id')
    deleteLiquidityMovement(@Param('id') id: string) {
        return this.groupsService.deleteLiquidityMovement(id);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('id'), entityBody('liquidityMovement', 'movementIds', { many: true }))
    @Post(':id/liquidity/movements/pay-many')
    payLiquidityMovements(@Param('id') id: string, @Body() body: PayLiquidityMovementsDto) {
        return this.groupsService.payLiquidityMovements(id, body.movementIds, body.amount);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get(':id/liquidity/savings-sources')
    getLiquiditySavingsSources(@Param('id') id: string) {
        return this.liquiditySavings.sources(id);
    }

    @Roles('admin')
    @GroupAdmin('write', groupParam('id'), entityBody('liquidityMovement', 'movementIds', { many: true }))
    @Post(':id/liquidity/movements/pay-with-savings')
    payLiquidityWithSavings(@Param('id') id: string, @Body() body: PayLiquidityWithSavingsDto, @CurrentUser() user: AuthUser) {
        return this.liquiditySavings.pay(id, body, user?.sub ?? '');
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('liquiditySavingsPayment', 'paymentId'))
    @Delete('liquidity/savings-payments/:paymentId')
    undoLiquiditySavingsPayment(@Param('paymentId', ParseUUIDPipe) paymentId: string) {
        return this.liquiditySavings.undo(paymentId);
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('liquidityMovement', 'id'))
    @Post('liquidity/movements/:id/pay')
    payLiquidityMovement(@Param('id') id: string, @Body() body: PayLiquidityMovementDto) {
        return this.groupsService.payLiquidityMovement(id, body.amount);
    }

    private assertSelfOrAdmin(targetUserId: string, currentUser: AuthUser) {
        if (currentUser.role !== 'admin' && currentUser.sub !== targetUserId) {
            throw new ForbiddenException('No puedes acceder a los datos de otro usuario');
        }
    }
}
