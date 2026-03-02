import { Controller, Post, Body, Get, Param } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) { }

    @Post('register')
    async register(@Body() body: any) {
        return await this.authService.register(body);
    }

    @Get('check-status/:cedula')
    async checkStatus(@Param('cedula') cedula: string) {
        return await this.authService.checkStatus(cedula);
    }

    @Post('login')
    async login(@Body() body: any) {
        return await this.authService.login(body);
    }

    @Get('admin/pending')
    async getPendingUsers() {
        return await this.authService.getPendingUsers();
    }

    @Get('admin/users')
    async getAllUsers() {
        return await this.authService.getAllUsers();
    }

    @Post('admin/approve/:id')
    async approveUser(@Param('id') id: string) {
        return await this.authService.approveUser(id);
    }

    @Post('admin/suspend/:id')
    async suspendUser(@Param('id') id: string) {
        return await this.authService.suspendUser(id);
    }

    @Post('admin/update/:id')
    async updateUser(@Param('id') id: string, @Body() body: any) {
        return await this.authService.updateUser(id, body);
    }

    @Post('admin/bulk-approve')
    async bulkApprove(@Body() body: { ids: string[] }) {
        return await this.authService.bulkApproveUsers(body.ids);
    }

    @Post('admin/bulk-suspend')
    async bulkSuspend(@Body() body: { ids: string[] }) {
        return await this.authService.bulkSuspendUsers(body.ids);
    }

    @Post('recover-request')
    async recoverRequest(@Body() body: { cedula: string }) {
        return await this.authService.recoverRequest(body.cedula);
    }

    @Post('admin/delete/:id')
    async deleteUser(@Param('id') id: string) {
        return await this.authService.deleteUser(id);
    }

    @Post('admin/bulk-delete')
    async bulkDeleteUsers(@Body('ids') ids: string[]) {
        return await this.authService.bulkDeleteUsers(ids);
    }
}
