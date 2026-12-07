import { Controller, Delete, Get, Post } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { AdminChannelService } from './admin-channel.service';

/** Canal de administración por WhatsApp (docs/canal-de-administracion.md). */
@Controller('admin-channel')
export class AdminChannelController {
    constructor(private readonly channel: AdminChannelService) { }

    @Roles('admin')
    @Get()
    status() {
        return this.channel.status();
    }

    @Roles('admin')
    @Post('test')
    test() {
        return this.channel.sendTest();
    }

    @Roles('admin')
    @Delete()
    async unlink() {
        await this.channel.unlink();
        return this.channel.status();
    }
}
