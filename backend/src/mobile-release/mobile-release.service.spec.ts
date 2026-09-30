import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { MobileReleaseService } from './mobile-release.service';

describe('MobileReleaseService', () => {
  let directory: string;
  let service: MobileReleaseService;
  const oldPath = process.env.MOBILE_RELEASES_PATH;
  const hash = 'a'.repeat(64);
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'soma-mobile-release-'));
    process.env.MOBILE_RELEASES_PATH = directory;
    service = new MobileReleaseService();
  });
  afterEach(async () => {
    if (oldPath === undefined) delete process.env.MOBILE_RELEASES_PATH;
    else process.env.MOBILE_RELEASES_PATH = oldPath;
    await rm(directory, { recursive: true });
  });
  it('does not advertise an APK that is missing or incomplete', async () => {
    await writeFile(
      join(directory, 'android.json'),
      JSON.stringify({
        version: '0.1.0',
        versionCode: 1,
        sha256: hash,
        size: 100,
        publishedAt: new Date().toISOString(),
      }),
    );
    await expect(service.current()).rejects.toThrow('no está disponible');
    await writeFile(join(directory, `${hash}.apk`), 'short');
    await expect(service.current()).rejects.toThrow('no está disponible');
  });
  it('accepts only exact hashes and rejects filesystem traversal', () => {
    expect(service.apkPath(hash)).toBe(join(directory, `${hash}.apk`));
    expect(() => service.apkPath('../secrets')).toThrow(
      'Versión no encontrada',
    );
  });
  it('publishes metadata only once the referenced file is complete', async () => {
    const release = {
      version: '0.1.0',
      versionCode: 1,
      sha256: hash,
      size: 5,
      publishedAt: new Date().toISOString(),
    };
    await writeFile(join(directory, `${hash}.apk`), 'ready');
    await writeFile(join(directory, 'android.json'), JSON.stringify(release));
    await expect(service.current()).resolves.toEqual(release);
  });
});
