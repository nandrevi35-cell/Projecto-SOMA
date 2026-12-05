import { AnnualPolicyDto } from './dto/annual-policy.dto';
import { SetCapitalBooksDto } from './dto/capital-books.dto';
import { Controller, Get, Post, Body, Param, Query, Delete, Put, ForbiddenException } from '@nestjs/common';
import { GroupsService } from './groups.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CreateGroupDto, AddMembersDto, AssignFamilyHeadDto, SetNotificationModeDto, SetGroupAdminDto, SetMemberSuspensionDto, GenerateFeesDto, GenerateConfiguredFeesDto, ReceiptAutomationDto, AddLiquidityMovementDto, PayLiquidityMovementDto, PayLiquidityMovementsDto, SetSomaMemberDto } from './dto/groups.dto';

@Controller('groups')
export class GroupsController {
    constructor(private readonly groupsService: GroupsService) { }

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
        return group;
    }

    @Roles('admin')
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

    @Roles('admin')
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
    @Post(':id/fees')
    generateFees(@Param('id') id: string, @Body() body: GenerateFeesDto) {
        return this.groupsService.generateFees(id, body);
    }

    // Solo admin: devuelve datos de TODOS los miembros. El socio usa las rutas acotadas a él
    // (member-view, charges/user/..., loans/user/...). Antes aceptaba 'user' y cualquier socio
    // con sesión podía leerlo a través de los proxies /api/admin/*.
    @Roles('admin')
    @Get(':id/fees')
    getGroupFees(@Param('id') slugOrId: string) {
        return this.groupsService.getGroupFees(slugOrId);
    }

    @Roles('admin')
    @Get(':id/liquidity/movements')
    getLiquidityMovements(@Param('id') id: string, @Query('period') period?: string) {
        return this.groupsService.getLiquidityMovements(id, period);
    }

    @Roles('admin')
    @Post(':id/liquidity/movements')
    addLiquidityMovement(@Param('id') id: string, @Body() body: AddLiquidityMovementDto) {
        return this.groupsService.addLiquidityMovement(id, body);
    }

    @Roles('admin')
    @Delete('liquidity/movements/:id')
    deleteLiquidityMovement(@Param('id') id: string) {
        return this.groupsService.deleteLiquidityMovement(id);
    }

    @Roles('admin')
    @Post(':id/liquidity/movements/pay-many')
    payLiquidityMovements(@Param('id') id: string, @Body() body: PayLiquidityMovementsDto) {
        return this.groupsService.payLiquidityMovements(id, body.movementIds, body.amount);
    }

    @Roles('admin')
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
