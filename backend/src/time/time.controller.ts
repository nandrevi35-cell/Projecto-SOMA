import { Controller, Get, Post, Body } from '@nestjs/common';
import { TimeService } from './time.service';

@Controller('time')
export class TimeController {
    constructor(private readonly timeService: TimeService) { }

    @Get()
    getConfig() {
        return this.timeService.getConfig();
    }

    @Post()
    async setTime(@Body('targetDate') targetDate: string | null) {
        await this.timeService.setTime(targetDate);
        return this.timeService.getConfig();
    }
}
