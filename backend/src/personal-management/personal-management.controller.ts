import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CreateCategoryDto, CreateProfileDto, CreateTransactionDto } from './dto/personal.dto';
import { PersonalManagementService } from './personal-management.service';

@Controller('personal-management')
@Roles('admin')
export class PersonalManagementController {
    constructor(private readonly service: PersonalManagementService) {}
    @Get() list() { return this.service.listProfiles(); }
    @Post(':userId/profile') createProfile(@Param('userId') userId: string, @Body() dto: CreateProfileDto) { return this.service.createProfile(userId, dto); }
    @Get(':userId') dashboard(@Param('userId') userId: string, @Query('month') month?: string) { return this.service.getDashboard(userId, month); }
    @Post(':userId/transactions') transaction(@Param('userId') userId: string, @Body() dto: CreateTransactionDto, @CurrentUser() actor: AuthUser) { return this.service.createTransaction(userId, dto, actor.sub); }
    @Post(':userId/categories') category(@Param('userId') userId: string, @Body() dto: CreateCategoryDto) { return this.service.createCategory(userId, dto); }
}
