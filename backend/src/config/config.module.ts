import { Global, Module } from '@nestjs/common';
import { AppConfig } from './configuration';

/**
 * Global so every module — including the ones configured with forRootAsync,
 * which resolve in their own context — can inject typed configuration without
 * importing anything.
 */
@Global()
@Module({
  providers: [AppConfig],
  exports: [AppConfig],
})
export class AppConfigModule {}
