import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';

import { AppModule } from './app.module';
import { AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  // bufferLogs so anything logged during startup still goes through pino.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.useLogger(logger);

  const config = app.get(AppConfig);

  app.setGlobalPrefix(config.apiPrefix);
  app.enableShutdownHooks();

  app.use(
    helmet({
      // The API serves JSON; Swagger UI needs its own inline assets.
      contentSecurityPolicy: config.isProduction ? undefined : false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Explicit origins, never '*'. env.validation.ts rejects '*' outright.
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept-Language'],
    maxAge: 86400,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      // Never echo the submitted value back — bodies carry OTPs and phones.
      validationError: { target: false, value: false },
    }),
  );

  if (config.swaggerEnabled) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Sawaari API')
        .setDescription(
          'Ride-hailing for Bihar. This document is generated from the DTOs and controllers, and ' +
            'is the contract the mobile app’s real service implementations are written against. ' +
            'Every success response is { data, meta? }; every error is ' +
            '{ statusCode, message, error, timestamp, path, code? }.',
        )
        .setVersion('0.1.0')
        .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
        .addTag('auth', 'Phone and OTP sign-in')
        .addTag('users', 'Rider profiles and saved places')
        .addTag('drivers', 'Driver state, location and dispatch')
        .addTag('vehicles', 'Ride types and vehicles')
        .addTag('pricing', 'Fare estimates, quotes, commission and promos')
        .addTag('trips', 'The ride lifecycle and driver earnings')
        .addTag('ratings', 'Post-trip ratings and tips')
        .addTag('wallet', 'Wallet balances and the ledger')
        .addTag('admin', 'Operations console: sign-in and the live trip board')
        .addTag('health', 'Liveness')
        .build(),
      { operationIdFactory: (_controller, method) => method },
    );

    SwaggerModule.setup(`${config.apiPrefix}/docs`, app, document, {
      swaggerOptions: { persistAuthorization: true, tagsSorter: 'alpha' },
      customSiteTitle: 'Sawaari API',
    });
  }

  await app.listen(config.port, '0.0.0.0');

  logger.log(
    `Sawaari API listening on :${config.port}${config.apiPrefix ? `/${config.apiPrefix}` : ''} ` +
      `(data source: ${config.useMockData ? 'mock fixtures' : 'postgres'})`,
  );
  if (config.swaggerEnabled) {
    logger.log(`API docs at http://localhost:${config.port}/${config.apiPrefix}/docs`);
  }
}

void bootstrap();
