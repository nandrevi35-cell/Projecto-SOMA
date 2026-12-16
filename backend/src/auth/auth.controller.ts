import { Controller, Post, Body, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { SessionService } from './session.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { AuthService } from './auth.service';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { RecoverRequestDto, RecoverVerifyDto } from './dto/recover.dto';
import { BulkIdsDto } from '../common/dto/bulk-ids.dto';
import { DeviceLinkService } from './device-link.service';
import { DeviceLinkRevokeDto, DeviceLinkStartDto, DeviceLinkUnlockDto, DeviceLinkVerifyDto, DeviceLoginDto } from './dto/device-link.dto';

@Controller('auth')
export class AuthController {
    constructor(
        private readonly authService: AuthService,
        private readonly sessions: SessionService,
        private readonly deviceLinks: DeviceLinkService,
    ) { }

    // --- Vincular la app con la cuenta (docs/vincular-cuenta.md) ---

    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 5, ttl: 60000 } }) // envía WhatsApp y prueba contraseñas
    @Post('device-link/start')
    async deviceLinkStart(@Body() body: DeviceLinkStartDto) {
        return await this.deviceLinks.start(body);
    }

    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 10, ttl: 60000 } }) // anti-adivinanza del código
    @Post('device-link/verify')
    async deviceLinkVerify(@Body() body: DeviceLinkVerifyDto) {
        return await this.deviceLinks.verify(body);
    }

    // Elegir huella, PIN o nada: con la sesión que abrió la vinculación (o cualquier otra
    // posterior de la misma cuenta) y el secreto del celular.
    @Post('device-link/unlock')
    async deviceLinkUnlock(@Body() body: DeviceLinkUnlockDto, @CurrentUser() user: AuthUser) {
        return await this.deviceLinks.setUnlock(String(user.sub), body);
    }

    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 10, ttl: 60000 } }) // el PIN además se cuenta por vínculo
    @Post('device-login')
    async deviceLogin(@Body() body: DeviceLoginDto) {
        return await this.deviceLinks.deviceLogin(body);
    }

    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 10, ttl: 60000 } })
    @Post('device-link/revoke')
    async deviceLinkRevoke(@Body() body: DeviceLinkRevokeDto) {
        return await this.deviceLinks.revoke(body);
    }

    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 5, ttl: 60000 } }) // anti-spam de registros
    @Post('register')
    async register(@Body() body: RegisterDto) {
        return await this.authService.register(body);
    }

    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 30, ttl: 60000 } }) // el registro consulta cada 3 s; más que eso es barrido de cédulas
    @Get('check-status/:cedula')
    async checkStatus(@Param('cedula') cedula: string) {
        return await this.authService.checkStatus(cedula);
    }

    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 10, ttl: 60000 } }) // 10 intentos/min por IP contra fuerza bruta
    @Post('login')
    async login(@Body() body: LoginDto) {
        return await this.authService.login(body);
    }

    @Get('session')
    session(@CurrentUser() user: AuthUser) {
        return { active: true, sessionId: user.sid || null };
    }

    @Post('logout')
    async logout(@CurrentUser() user: AuthUser) {
        await this.sessions.revoke(user);
        return { success: true };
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

    // Crear la contraseña propia al entrar con la provisional (la cédula), o cambiarla sabiendo
    // la actual (docs/activacion-de-cuentas.md). Sin códigos por WhatsApp.
    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 10, ttl: 60000 } }) // igual que el login: fuerza bruta
    @Post('change-password')
    async changePassword(@Body() body: ChangePasswordDto) {
        return await this.authService.changePassword(body);
    }

    // Olvidé mi contraseña: código de 6 dígitos al WhatsApp registrado (docs/activacion-de-cuentas.md).
    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 5, ttl: 60000 } }) // envía WhatsApp: anti-spam + anti-abuso
    @Post('recover-request')
    async recoverRequest(@Body() body: RecoverRequestDto) {
        return await this.authService.recoverRequest(body.cedula);
    }

    @Public()
    @UseGuards(ThrottlerGuard)
    @Throttle({ default: { limit: 10, ttl: 60000 } }) // anti-adivinanza del código de recuperación
    @Post('recover-verify')
    async recoverVerify(@Body() body: RecoverVerifyDto) {
        return await this.authService.recoverVerify(body);
    }

    // «Restablecer contraseña» en Usuarios: vuelve a ser la cédula.
    @Roles('admin')
    @Post('admin/reset-password/:id')
    async resetPassword(@Param('id', ParseUUIDPipe) id: string) {
        return await this.authService.resetPasswordToCedula(id);
    }

    // Respaldo manual de la verificación del número (docs/verificacion-de-whatsapp.md).
    @Roles('admin')
    @Post('admin/verify-whatsapp/:id')
    async verifyWhatsapp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
        return await this.authService.adminVerifyWhatsapp(id, String(user?.sub ?? 'admin'));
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
