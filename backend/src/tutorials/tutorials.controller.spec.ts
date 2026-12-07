import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { TutorialsController } from './tutorials.controller';

describe('GET /tutorials/:file (servidor real en memoria)', () => {
    let app: INestApplication;
    let server: Parameters<typeof request>[0];
    let dir: string;
    const video = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

    beforeAll(async () => {
        dir = mkdtempSync(join(tmpdir(), 'soma-tutorials-'));
        writeFileSync(join(dir, 'prestamo.mp4'), video);
        writeFileSync(join(dir, 'prestamo.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
        process.env.TUTORIALS_PATH = dir;
        const moduleRef = await Test.createTestingModule({ controllers: [TutorialsController] }).compile();
        app = moduleRef.createNestApplication();
        await app.init();
        server = app.getHttpServer() as Parameters<typeof request>[0];
    });
    afterAll(async () => {
        await app.close();
        rmSync(dir, { recursive: true, force: true });
        delete process.env.TUTORIALS_PATH;
    });

    it('entrega el video entero con su tipo y anuncia rangos', async () => {
        const res = await request(server).get('/tutorials/prestamo.mp4').buffer(true).parse((r, cb) => {
            const chunks: Buffer[] = [];
            r.on('data', (c: Buffer) => chunks.push(c));
            r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('video/mp4');
        expect(res.headers['accept-ranges']).toBe('bytes');
        expect((res.body as Buffer).length).toBe(1000);
    });

    it('entrega un tramo con 206 (lo que piden los celulares)', async () => {
        const res = await request(server).get('/tutorials/prestamo.mp4').set('Range', 'bytes=100-199').buffer(true).parse((r, cb) => {
            const chunks: Buffer[] = [];
            r.on('data', (c: Buffer) => chunks.push(c));
            r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
        expect(res.status).toBe(206);
        expect(res.headers['content-range']).toBe('bytes 100-199/1000');
        expect(res.headers['content-length']).toBe('100');
        expect((res.body as Buffer).equals(video.subarray(100, 200))).toBe(true);
    });

    it('un rango imposible es 416', async () => {
        const res = await request(server).get('/tutorials/prestamo.mp4').set('Range', 'bytes=5000-');
        expect(res.status).toBe(416);
        expect(res.headers['content-range']).toBe('bytes */1000');
    });

    it('la portada sale como JPEG; lo demás no existe', async () => {
        const poster = await request(server).get('/tutorials/prestamo.jpg');
        expect(poster.status).toBe(200);
        expect(poster.headers['content-type']).toBe('image/jpeg');
        expect((await request(server).get('/tutorials/activar.mp4')).status).toBe(404); // nombre válido, archivo ausente
        expect((await request(server).get('/tutorials/otro.mp4')).status).toBe(404);
        expect((await request(server).get('/tutorials/..%2Fsecreto.mp4')).status).toBe(404);
    });
});
