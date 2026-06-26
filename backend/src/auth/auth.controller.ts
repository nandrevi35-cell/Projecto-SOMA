import { Controller, Post, Body, Get, Param } from '@nestjs/common';
import { AuthService } from './auth.service';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { RecoverRequestDto, RecoverVerifyDto } from './dto/recover.dto';
import { BulkIdsDto } from '../common/dto/bulk-ids.dto';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) { }

    @Public()
    @Post('register')
    async register(@Body() body: RegisterDto) {
        return await this.authService.register(body);
    }

    @Public()
    @Get('check-status/:cedula')
    async checkStatus(@Param('cedula') cedula: string) {
        return await this.authService.checkStatus(cedula);
    }

    @Public()
    @Post('login')
    async login(@Body() body: LoginDto) {
        return await this.authService.login(body);
    }

    @Roles('admin')
    @Get('admin/pending')
    async getPendingUsers() {
        return await this.authService.getPendingUsers();
    }

    @Roles('admin')
    @Get('admin/users')
    async getAllUsers() {
        return await this.authService.getAllUsers();
    }

    @Roles('admin')
    @Post('admin/approve/:id')
    async approveUser(@Param('id') id: string) {
        return await this.authService.approveUser(id);
    }

    @Roles('admin')
    @Post('admin/suspend/:id')
    async suspendUser(@Param('id') id: string) {
        return await this.authService.suspendUser(id);
    }

    @Roles('admin')
    @Post('admin/update/:id')
    async updateUser(@Param('id') id: string, @Body() body: UpdateUserDto) {
        return await this.authService.updateUser(id, body);
    }

    @Roles('admin')
    @Post('admin/bulk-approve')
    async bulkApprove(@Body() body: BulkIdsDto) {
        return await this.authService.bulkApproveUsers(body.ids);
    }

    @Roles('admin')
    @Post('admin/bulk-suspend')
    async bulkSuspend(@Body() body: BulkIdsDto) {
        return await this.authService.bulkSuspendUsers(body.ids);
    }

    @Public()
    @Post('recover-request')
    async recoverRequest(@Body() body: RecoverRequestDto) {
        return await this.authService.recoverRequest(body.cedula);
    }

    @Public()
    @Post('recover-verify')
    async recoverVerify(@Body() body: RecoverVerifyDto) {
        return await this.authService.recoverVerify(body);
    }

    @Roles('admin')
    @Post('admin/delete/:id')
    async deleteUser(@Param('id') id: string) {
        return await this.authService.deleteUser(id);
    }

    @Roles('admin')
    @Post('admin/bulk-delete')
    async bulkDeleteUsers(@Body() body: BulkIdsDto) {
        return await this.authService.bulkDeleteUsers(body.ids);
    }
}
