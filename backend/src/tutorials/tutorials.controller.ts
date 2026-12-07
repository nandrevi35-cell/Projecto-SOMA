import { Controller, Get, Headers, HttpStatus, NotFoundException, Param, Res, StreamableFile } from '@nestjs/common';
import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import { resolve } from 'path';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { parseByteRange, tutorialFile, tutorialsDirectory } from './tutorials';

@Public()
@Controller('tutorials')
export class TutorialsController {
    @Get(':file')
    async video(
        @Param('file') requested: string,
        @Headers('range') range: string | undefined,
        @Res({ passthrough: true }) response: Response,
    ) {
        const target = tutorialFile(requested);
        if (!target) throw new NotFoundException('Video no encontrado');
        const path = resolve(tutorialsDirectory(), `${target.name}.${target.ext}`);
        const file = await stat(path).catch(() => null);
        if (!file?.isFile()) throw new NotFoundException('Video no encontrado');

        response.set({
            'Content-Type': target.contentType,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
        });
        const byteRange = parseByteRange(range, file.size);
        if (byteRange === 'invalid') {
            response.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE).set('Content-Range', `bytes */${file.size}`);
            return;
        }
        if (byteRange) {
            response.status(HttpStatus.PARTIAL_CONTENT).set({
                'Content-Range': `bytes ${byteRange.start}-${byteRange.end}/${file.size}`,
                'Content-Length': String(byteRange.end - byteRange.start + 1),
            });
            return new StreamableFile(createReadStream(path, byteRange));
        }
        response.set('Content-Length', String(file.size));
        return new StreamableFile(createReadStream(path));
    }
}
