import { Controller, Post, Req, Res, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import { exec } from 'child_process';
import * as crypto from 'crypto';
import { Public } from '../common/decorators/public.decorator';

@Controller('webhook')
export class WebhookController {
    @Public()
    @Post('github')
    handleGithubWebhook(@Req() req: Request, @Res() res: Response) {
        if (!this.isValidSignature(req)) {
            console.warn('[SOMA Webhook] Firma inválida o ausente. Petición rechazada.');
            return res.status(HttpStatus.UNAUTHORIZED).send('Invalid signature');
        }

        const event = req.headers['x-github-event'];

        if (event === 'push') {
            const body = req.body;
            // Solo desplegamos si el push es en la rama dev
            if (body.ref === 'refs/heads/dev') {
                console.log('[SOMA Webhook] Push en rama dev recibido. Iniciando despliegue...');
                res.status(HttpStatus.OK).send('Deployment started');

                // Ejecuta el script en segundo plano con nohup para que sobreviva al reinicio del backend
                exec(
                    'nohup bash /opt/soma/deploy.sh > /root/soma-deploy.log 2>&1 &',
                    { maxBuffer: 1024 * 1024 * 10 },
                    (error, stdout, stderr) => {
                        if (error) {
                            console.error(`[SOMA Webhook] Error: ${error.message}`);
                            return;
                        }
                        if (stderr) {
                            console.error(`[SOMA Webhook] Stderr: ${stderr}`);
                        }
                        console.log(`[SOMA Webhook] Deploy finalizado:\n${stdout}`);
                    },
                );
                return;
            }
        }

        res.status(HttpStatus.OK).send('Evento ignorado');
    }

    private isValidSignature(req: Request): boolean {
        const secret = process.env.GITHUB_WEBHOOK_SECRET;
        if (!secret) {
            console.error('[SOMA Webhook] GITHUB_WEBHOOK_SECRET no configurado, rechazando por seguridad.');
            return false;
        }

        const signatureHeader = req.headers['x-hub-signature-256'] as string | undefined;
        const rawBody = (req as any).rawBody as Buffer | undefined;
        if (!signatureHeader || !rawBody) return false;

        const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

        const a = Buffer.from(signatureHeader);
        const b = Buffer.from(expected);
        if (a.length !== b.length) return false;

        return crypto.timingSafeEqual(a, b);
    }
}
