import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors();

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
