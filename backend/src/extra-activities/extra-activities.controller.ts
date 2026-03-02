import { Controller, Get, Post, Patch, Delete, Body, Param } from '@nestjs/common';
import { ExtraActivitiesService } from './extra-activities.service';

@Controller('extra-activities')
export class ExtraActivitiesController {
    constructor(private readonly service: ExtraActivitiesService) { }

    @Post()
    async createActivity(@Body() dto: {
        groupId: string;
        name: string;
        unitLabel: string;
        termMonths: number;
        paymentDeadlineDay: number;
        investmentCost: number;
        assignments: { memberId: string; quantity: number; pricePerUnit: number }[];
        simulatedDate?: string;
    }) {
        return this.service.createActivity(dto);
    }

    @Patch(':id')
    async updateActivity(@Param('id') id: string, @Body() dto: {
        groupId: string;
        name: string;
        unitLabel: string;
        termMonths: number;
        paymentDeadlineDay: number;
        investmentCost: number;
        assignments: { memberId: string; quantity: number; pricePerUnit: number }[];
        simulatedDate?: string;
    }) {
        return this.service.updateActivity(id, dto);
    }

    @Get('group/:groupId')
    async getActivitiesByGroup(@Param('groupId') groupId: string) {
        return this.service.getActivitiesByGroup(groupId);
    }

    @Delete(':id')
    async deleteActivity(@Param('id') id: string) {
        return this.service.deleteActivity(id);
    }
}
