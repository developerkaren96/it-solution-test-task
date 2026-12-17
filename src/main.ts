import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const port = process.env.PORT ?? 3917;
  await app.listen(port);
  Logger.log(`Wallet API listening on port ${port}`, 'Bootstrap');
}

await bootstrap();
