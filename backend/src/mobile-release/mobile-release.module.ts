import { Module } from '@nestjs/common';
import { MobileReleaseController } from './mobile-release.controller';
import { MobileReleaseService } from './mobile-release.service';

@Module({
  controllers: [MobileReleaseController],
  providers: [MobileReleaseService],
})
export class MobileReleaseModule {}
