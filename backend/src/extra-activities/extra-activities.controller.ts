import { Controller, Get, Post, Patch, Delete, Body, Param, ParseUUIDPipe } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { RegisterExternalSaleDto, ReverseExternalSaleDto } from '../capital/dto/capital.dto';
import { ExtraActivitiesService } from './extra-activities.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CreateExtraActivityDto, UpdateExtraActivityDto } from './dto/extra-activities.dto';

@Controller('extra-activities')
export class ExtraActivitiesController {
    constructor(private readonly service: ExtraActivitiesService) { }

    @Roles('admin')
    @Post()
    async createActivity(@Body() dto: CreateExtraActivityDto) {
        return this.service.createActivity(dto);
    }

    @Roles('admin')
    @Patch(':id')
    async updateActivity(@Param('id') id: string, @Body() dto: UpdateExtraActivityDto) {
        return this.service.updateActivity(id, dto);
    }

    // Solo admin: lista participantes y montos de todo el grupo (solo lo usa el panel).
    @Roles('admin')
    @Get('group/:groupId')
    async getActivitiesByGroup(@Param('groupId') groupId: string) {
        return this.service.getActivitiesByGroup(groupId);
    }

    // Ventas a personas de fuera del grupo (docs/ahorro-extra.md §2.8).
    @Roles('admin')
    @Get(':id/external-sales')
    listExternalSales(@Param('id', ParseUUIDPipe) id: string) {
        return this.service.listExternalSales(id);
    }

    @Roles('admin')
    @Post(':id/external-sales')
    registerExternalSale(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RegisterExternalSaleDto, @CurrentUser() user: AuthUser) {
        return this.service.registerExternalSale(id, dto, user.sub);
    }

    @Roles('admin')
    @Post(':id/external-sales/:saleId/reverse')
    reverseExternalSale(
        @Param('id', ParseUUIDPipe) id: string,
        @Param('saleId', ParseUUIDPipe) saleId: string,
        @Body() dto: ReverseExternalSaleDto,
        @CurrentUser() user: AuthUser,
    ) {
        return this.service.reverseExternalSale(id, saleId, dto.reason, user.sub);
    }

    @Roles('admin')
    @Delete(':id')
    async deleteActivity(@Param('id') id: string) {
        return this.service.deleteActivity(id);
    }
}
