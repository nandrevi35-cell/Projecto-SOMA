import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { createReadStream } from 'fs';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { MobileReleaseService } from './mobile-release.service';

@Public()
@Controller('mobile-release')
export class MobileReleaseController {
  constructor(private readonly releases: MobileReleaseService) {}

  @Get('android')
  async current(@Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'public, max-age=60');
    return this.releases.current();
  }

  @Get('android/:hash')
  async download(
    @Param('hash') hash: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const release = await this.releases.current();
    if (hash !== release.sha256)
      throw new NotFoundException('Versión no encontrada');
    response.set({
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Disposition': `attachment; filename="SOMA-${release.version}.apk"`,
      'Content-Length': String(release.size),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(createReadStream(this.releases.apkPath(hash)));
  }
}
