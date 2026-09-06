import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppConfig } from '../../config/configuration';
import { DatabaseService } from '../../database/database.service';
import { Public } from '../../common/decorators/public.decorator';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfig,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Liveness and which data source is in play' })
  async check(): Promise<{
    status: 'ok' | 'degraded';
    dataSource: 'mock' | 'postgres';
    database: { ok: boolean; detail: string };
    uptimeSeconds: number;
  }> {
    const database = await this.db.healthCheck();
    return {
      status: database.ok ? 'ok' : 'degraded',
      dataSource: this.config.useMockData ? 'mock' : 'postgres',
      database,
      uptimeSeconds: Math.round(process.uptime()),
    };
  }
}
