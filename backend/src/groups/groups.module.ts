import { Module } from '@nestjs/common';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';
import { DatabaseService } from '../database.service';
import { TimeService } from '../time/time.service';
import { ChargesModule } from '../charges/charges.module';

@Module({
    imports: [ChargesModule],
    controllers: [GroupsController],
    providers: [GroupsService, DatabaseService, TimeService],
    exports: [GroupsService],
})
export class GroupsModule { }
