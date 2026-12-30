import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { AppConfig } from '../../config/configuration';
import { DispatchService } from './dispatch.service';

/** How often lapsed offers are swept up. Offers last 25 seconds. */
const SWEEP_INTERVAL_MS = 5_000;

/**
 * The thing that makes dispatch happen without anybody asking.
 *
 * A plain interval rather than @nestjs/schedule or a job queue, for two
 * reasons: it adds no dependency, and it is honest about what it is. Running
 * two API instances would run two sweepers, which is survivable only because
 * every write it makes is guarded by the database — an offer already expired
 * cannot be expired twice, and a trip with offers out is left alone. Beyond
 * one instance this wants a real queue with a lock, and that is a deployment
 * decision (DEC-10) rather than something to pick quietly here.
 */
@Injectable()
export class DispatchScheduler implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DispatchScheduler.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly dispatch: DispatchService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    // Tests drive sweep() directly; a background timer there would make them
    // depend on wall-clock timing and fail at random.
    if (this.config.nodeEnv === 'test') {
      this.logger.log('NODE_ENV=test — dispatch sweeper not started');
      return;
    }

    this.timer = setInterval(() => void this.tick(), SWEEP_INTERVAL_MS);
    // Do not hold the process open on shutdown.
    this.timer.unref?.();
    this.logger.log(`Dispatch sweeper running every ${SWEEP_INTERVAL_MS / 1000}s`);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Public so a test or an ops endpoint can force one without waiting. */
  async tick(): Promise<void> {
    // A slow sweep must not overlap itself and offer the same ride twice.
    if (this.running) return;
    this.running = true;
    try {
      const results = await this.dispatch.sweep();
      if (results.length > 0) {
        this.logger.log({ trips: results.length }, 'Dispatch sweep moved trips on');
      }
    } catch (error) {
      this.logger.error({ err: error }, 'Dispatch sweep failed');
    } finally {
      this.running = false;
    }
  }
}
