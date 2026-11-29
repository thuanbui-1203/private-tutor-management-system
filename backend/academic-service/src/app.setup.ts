import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const SERVICE_NAME = 'academic-service';
export const DEFAULT_PORT = 3005;

/** Applies settings shared by main.ts and tests, so tests boot the app as production does. */
export function configureApp(app: INestApplication): void {
  app.enableShutdownHooks();
  // A file arrives as base64 JSON, one per request: 5 MB becomes about 6.7 MB.
  (app as NestExpressApplication).useBodyParser('json', { limit: '8mb' });
  const config = new DocumentBuilder().setTitle(SERVICE_NAME).setVersion('0.1.0').build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
