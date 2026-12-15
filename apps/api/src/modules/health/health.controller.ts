import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { HealthService, type HealthReport } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /**
   * Standard health check endpoint for load balancers and uptime monitors.
   * Returns 200 OK when all dependencies are up, or 503 Service Unavailable otherwise.
   */
  @Public()
  @SkipThrottle()
  @Get()
  async check(): Promise<HealthReport> {
    const report = await this.healthService.check();

    if (report.status !== 'healthy') {
      const errors: Record<string, string[]> = {};
      if (report.checks.database.status === 'down') {
        errors.database = [
          report.checks.database.error ?? 'Database unavailable',
        ];
      }
      if (report.checks.redis.status === 'down') {
        errors.redis = [report.checks.redis.error ?? 'Redis unavailable'];
      }

      throw new ServiceUnavailableException({
        message: 'Service Unavailable',
        error: errors,
      });
    }

    return report;
  }
}
