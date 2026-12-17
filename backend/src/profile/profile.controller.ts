import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { ProfileService } from './profile.service';
import { CreateProfileRequestDto, ResolveProfileRequestDto, StartPhoneChangeDto, UpdateProfileDto, VerifyPhoneChangeDto } from './profile.dto';

/** Perfil del socio (docs/perfil.md): siempre el `sub` del JWT, nunca un id de la URL. */
@Controller('profile')
export class ProfileController {
    constructor(private readonly profile: ProfileService) {}

    @Roles('user') @Get('me')
    get(@CurrentUser() user: AuthUser) {
        return this.profile.get(user.sub);
    }

    @Roles('user') @Put('me')
    update(@CurrentUser() user: AuthUser, @Body() body: UpdateProfileDto) {
        return this.profile.update(user.sub, body);
    }

    @Roles('user') @Post('me/phone')
    startPhone(@CurrentUser() user: AuthUser, @Body() body: StartPhoneChangeDto) {
        return this.profile.startPhoneChange(user.sub, body.phone);
    }

    @Roles('user') @Post('me/phone/verify')
    verifyPhone(@CurrentUser() user: AuthUser, @Body() body: VerifyPhoneChangeDto) {
        return this.profile.verifyPhoneChange(user.sub, body.changeId, body.code);
    }

    @Roles('user') @Post('me/requests')
    request(@CurrentUser() user: AuthUser, @Body() body: CreateProfileRequestDto) {
        return this.profile.createRequest(user.sub, body);
    }

    @Roles('user') @Delete('me/requests/:id')
    cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
        return this.profile.cancelRequest(user.sub, id);
    }

    @Roles('admin') @Get('requests')
    list(@Query('status') status?: string) {
        return this.profile.listRequests(status === 'all' ? 'all' : 'pending');
    }

    @Roles('admin') @Post('requests/:id/approve')
    approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: ResolveProfileRequestDto) {
        return this.profile.resolveRequest(id, true, `admin:${user.sub}`, body.note);
    }

    @Roles('admin') @Post('requests/:id/reject')
    reject(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: ResolveProfileRequestDto) {
        return this.profile.resolveRequest(id, false, `admin:${user.sub}`, body.note);
    }
}
