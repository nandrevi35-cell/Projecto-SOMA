import { Controller, Post, Req, Res, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import { exec } from 'child_process';

@Controller('webhook')
export class WebhookController {
    @Post('github')
    handleGithubWebhook(@Req() req: Request, @Res() res: Response) {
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
}
