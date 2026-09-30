import { Injectable, NotFoundException } from '@nestjs/common';
import { readFile, stat } from 'fs/promises';
import { resolve } from 'path';

export interface AndroidRelease {
  version: string;
  versionCode: number;
  sha256: string;
  size: number;
  publishedAt: string;
}

@Injectable()
export class MobileReleaseService {
  readonly directory = resolve(
    process.env.MOBILE_RELEASES_PATH ||
      resolve(
        process.env.RECEIPTS_STORAGE_PATH || '/app/storage/receipts',
        'mobile-releases',
      ),
  );

  async current(): Promise<AndroidRelease> {
    try {
      const release = JSON.parse(
        await readFile(resolve(this.directory, 'android.json'), 'utf8'),
      ) as AndroidRelease;
      if (
        !/^\d+\.\d+\.\d+$/.test(release.version) ||
        !Number.isSafeInteger(release.versionCode) ||
        release.versionCode < 1 ||
        !/^[a-f0-9]{64}$/.test(release.sha256) ||
        !Number.isSafeInteger(release.size) ||
        release.size <= 0 ||
        !Number.isFinite(Date.parse(release.publishedAt))
      )
        throw new Error('Invalid release');
      const file = await stat(this.apkPath(release.sha256));
      if (!file.isFile() || file.size !== release.size)
        throw new Error('Incomplete release');
      return release;
    } catch {
      throw new NotFoundException(
        'La aplicación todavía no está disponible para descargar.',
      );
    }
  }

  apkPath(hash: string): string {
    if (!/^[a-f0-9]{64}$/.test(hash))
      throw new NotFoundException('Versión no encontrada');
    return resolve(this.directory, `${hash}.apk`);
  }
}
