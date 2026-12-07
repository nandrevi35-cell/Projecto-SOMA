import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { jsonBodyParsers } from './common/body-limits';
import { assertStartupSecrets } from './common/startup-checks';

// No hace falta polyfill de `crypto` para @nestjs/schedule: producción y CI corren en
// Node 20 (fijado en nixpacks.toml), donde `crypto.randomUUID()` ya es global.

async function bootstrap() {
  // Sin JWT_SECRET (o con el de ejemplo) cualquiera podría firmar tokens de admin: no arranca.
  assertStartupSecrets();

  // El cuerpo lo parsea jsonBodyParsers() con un límite por ruta (ver más abajo), no el
  // parser por defecto de Nest.
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  // Headers de seguridad estándar (HSTS, X-Content-Type-Options, anti-clickjacking,
  // etc.). Se desactiva CSP (esta API sirve JSON, no HTML a un navegador -- una CSP acá
  // no protege nada y puede sorprender) y CORP (las imágenes de comprobantes las sirve el
  // proxy de Next server-side, no el navegador contra este backend directo).
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));

  // CORS: el navegador nunca llama a este backend directo (todo pasa por las rutas /api de
  // Next, del lado del servidor), así que sin CORS_ORIGIN no se permite ningún origen. Antes
  // el valor por defecto era permisivo (cualquier origen, con credenciales).
  const corsOrigin = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
    : false;
  app.enableCors({ origin: corsOrigin, credentials: true });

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

  // 1 MB en general; más solo en las rutas que reciben archivos en base64 (webhook de
  // comprobantes, constancias del cierre, PDF de bienvenida). Ver common/body-limits.ts.
  app.use(...jsonBodyParsers());

  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }));

  const port = process.env.PORT ?? 5000;
  await app.listen(port, '0.0.0.0');
  console.log(`Backend running on http://0.0.0.0:${port}`);
}
void bootstrap();
