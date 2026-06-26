import { Controller, Get, Post, Body } from '@nestjs/common';
import { TimeService } from './time.service';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('time')
export class TimeController {
    constructor(private readonly timeService: TimeService) { }

    @Public()
    @Get()
    getConfig() {
        return this.timeService.getConfig();
    }

    @Roles('admin')
    @Post()
    async setTime(@Body('targetDate') targetDate: string | null) {
        await this.timeService.setTime(targetDate);
        return this.timeService.getConfig();
    }
}
