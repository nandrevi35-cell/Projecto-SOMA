import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

// @nestjs/schedule asume `crypto.randomUUID()` como global (disponible en Node 19+).
// El runtime de producción está en Node 18, donde `crypto` no es global -- sin esto,
// cualquier @Cron() sin `name` explícito tira el proceso entero al iniciar.
if (typeof (globalThis as any).crypto === 'undefined') {
  (globalThis as any).crypto = require('crypto').webcrypto ?? require('crypto');
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors();

  // Confía en 1 hop de proxy (Traefik) para que req.ip sea la IP REAL del cliente y no
  // la interna del proxy. Sin esto, el rate-limit de /auth (ThrottlerGuard) contaría a
  // todos los usuarios bajo la misma IP del proxy -> un límite global compartido. Con
  // `1` (cuenta desde el socket) el valor lo pone Traefik y no es falsificable por el
  // cliente. Solo afecta al throttling de auth; ningún otro flujo depende de req.ip.
  (app.getHttpAdapter().getInstance() as any).set('trust proxy', 1);

  // Sin esto, un SIGTERM (deploy, restart) mata el proceso en seco sin avisarle a
  // nadie -- NotificationQueueService usa este hook (OnApplicationShutdown) para
  // esperar a que termine el envío de WhatsApp en curso antes de dejar morir el
  // proceso, evitando el caso real encontrado en producción: un mensaje que Evolution
  // API ya había entregado, pero cuya actualización de notification_logs a 'sent'
  // quedó cortada a mitad de camino por el redeploy.
  app.enableShutdownHooks();

  // Increase payload limit. El "verify" guarda el body crudo en req.rawBody,
  // necesario para validar la firma HMAC del webhook de GitHub.
  // @ts-ignore
  const express = require('express');
  app.use(express.json({
    limit: '50mb',
    verify: (req: any, buf: Buffer) => { req.rawBody = buf; },
  }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }));

  const port = process.env.PORT ?? 5000;
  await app.listen(port, '0.0.0.0');
  console.log(`Backend running on http://0.0.0.0:${port}`);
}
bootstrap();
