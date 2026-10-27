import { Controller, Get, Post, Patch, Delete, Body, Param } from '@nestjs/common';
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

    @Roles('admin')
    @Delete(':id')
    async deleteActivity(@Param('id') id: string) {
        return this.service.deleteActivity(id);
    }
}
