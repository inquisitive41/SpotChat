import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module.js';
import { ConfigService } from '@nestjs/config';
import { BigIntInterceptor } from './common/interceptors/bigint.interceptor.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { RateLimiterGuard } from './common/guards/rate-limiter.guard.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  // Set global endpoint prefix version
  app.setGlobalPrefix('api/v1');

  // Configure global validation options
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Apply global exception filter
  app.useGlobalFilters(new HttpExceptionFilter());

  // Apply global interceptor to serialize BigInt correctly
  app.useGlobalInterceptors(new BigIntInterceptor());

  // Apply global rate limiter guard
  app.useGlobalGuards(new RateLimiterGuard());

  // Configure CORS
  const corsOrigin = configService.get<string>('CORS_ORIGIN') || '*';
  app.enableCors({
    origin: corsOrigin,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });

  const port = configService.get<number>('PORT') || 3000;
  await app.listen(port);
  console.log(`SPOT CHAT Backend listening on port ${port}`);
}

bootstrap();
