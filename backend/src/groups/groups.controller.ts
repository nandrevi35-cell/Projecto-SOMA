import { Controller, Get, Post, Body, Param, Delete, Query } from '@nestjs/common';
import { GroupsService } from './groups.service';

@Controller('groups')
export class GroupsController {
    constructor(private readonly groupsService: GroupsService) { }

    @Get()
    getAllGroups() {
        return this.groupsService.getAllGroups();
    }

    @Post()
    createGroup(@Body() body: { name: string; members: string[]; icon?: string }) {
        console.log('CONTROLLER createGroup Body:', body);
        return this.groupsService.createGroup(body.name, body.members, body.icon);
    }

    @Post(':id/members')
    addMembers(@Param('id') id: string, @Body() body: { members: string[] }) {
        return this.groupsService.addMembers(id, body.members);
    }

    @Get(':id')
    getGroup(@Param('id') id: string) {
        return this.groupsService.getGroup(id);
    }

    @Delete(':id/members/:userId')
    removeMember(@Param('id') groupId: string, @Param('userId') userId: string) {
        return this.groupsService.removeMember(groupId, userId);
    }

    @Delete(':id')
    deleteGroup(@Param('id') id: string) {
        return this.groupsService.deleteGroup(id);
    }
    @Get('user/:userId')
    getUserGroups(@Param('userId') userId: string) {
        return this.groupsService.getUserGroups(userId);
    }
    @Post(':id/config')
    updateConfig(@Param('id') id: string, @Body() body: any) {
        return this.groupsService.updateGroupConfig(id, body);
    }

    @Post(':id/members/:userId/family-head')
    assignFamilyHead(
        @Param('id') groupId: string, // groupId is likely the slug in route? No, service handles slugOrId?
        // Wait, removeMember calls removeMember(groupId, userId). Service expects ID for update queries in some cases.
        // But getGroup handles slug. createGroup returns object.
        // ensure assignFamilyHead handles logic.
        // Actually, assignFamilyHead uses `groupId` directly in SQL: "WHERE group_id = $2".
        // This means it MUST be a UUID.
        // If the route passes a slug (e.g. /groups/my-group/...), then `id` param is "my-group".
        // The service method `assignFamilyHead` expects `groupId` UUID.
        // I should probably lookup the group first if it's a slug.
        // Or I can update `assignFamilyHead` in service to verify/resolve group.
        // Let's perform the resolution in service or assume the frontend passes ID?
        // Frontend uses slugs in URL.
        // So I should resolve it.
        // I will first patch the service to resolve Slug to ID, similar to `addMembers`.
        @Param('userId') userId: string,
        @Body() body: { headId: string | null }
    ) {
        return this.groupsService.assignFamilyHead(groupId, userId, body.headId);
    }

    @Post(':id/fees')
    generateFees(@Param('id') id: string, @Body() body: any) {
        return this.groupsService.generateFees(id, body);
    }

    @Get(':id/fees')
    getGroupFees(@Param('id') slugOrId: string) {
        return this.groupsService.getGroupFees(slugOrId);
    }

    @Get(':id/liquidity/movements')
    getLiquidityMovements(@Param('id') id: string, @Query('period') period: string) {
        return this.groupsService.getLiquidityMovements(id, period);
    }

    @Post(':id/liquidity/movements')
    addLiquidityMovement(@Param('id') id: string, @Body() body: any) {
        return this.groupsService.addLiquidityMovement(id, body);
    }

    @Delete('liquidity/movements/:id')
    deleteLiquidityMovement(@Param('id') id: string) {
        return this.groupsService.deleteLiquidityMovement(id);
    }

    @Post('liquidity/movements/:id/pay')
    payLiquidityMovement(@Param('id') id: string, @Body() body: { amount: number }) {
        return this.groupsService.payLiquidityMovement(id, body.amount);
    }
}
