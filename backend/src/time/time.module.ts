import { Module, forwardRef } from '@nestjs/common';
import { TimeController } from './time.controller';
import { TimeService } from './time.service';
import { DatabaseService } from '../database.service';

@Module({
    controllers: [TimeController],
    providers: [TimeService, DatabaseService],
    exports: [TimeService]
})
export class TimeModule { }
