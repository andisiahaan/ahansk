import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CacheService } from '../../infrastructure/cache/cache.service';

export type DependencyState = 'up' | 'down';

export interface DependencyCheck {
  status: DependencyState;
  latencyMs: number;
  error?: string;
}

export interface MemoryCheck {
  status: 'up';
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
}

export interface HealthReport {
  status: 'healthy' | 'unhealthy';
  version: string;
  uptime: number;
  timestamp: string;
  checks: {
    database: DependencyCheck;
    redis: DependencyCheck;
    memory: MemoryCheck;
  };
}

const HEALTH_CHECK_TIMEOUT_MS = 2000;
const HEALTH_CACHE_KEY = 'health:ping';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  /**
   * Run liveness and readiness checks against core dependencies (DB, Redis, memory).
   */
  async check(): Promise<HealthReport> {
    const [database, redis] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
    ]);

    const memory = this.checkMemory();
    const isHealthy = database.status === 'up' && redis.status === 'up';

    return {
      status: isHealthy ? 'healthy' : 'unhealthy',
      version: process.env.npm_package_version || '1.0.0',
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      checks: {
        database,
        redis,
        memory,
      },
    };
  }

  private async checkDatabase(): Promise<DependencyCheck> {
    return this.measureCheck('database', async () => {
      await this.prisma.$queryRaw`SELECT 1`;
    });
  }

  private async checkRedis(): Promise<DependencyCheck> {
    return this.measureCheck('redis', async () => {
      await this.cache.set(HEALTH_CACHE_KEY, '1', 5);
      const value = await this.cache.get<string>(HEALTH_CACHE_KEY);
      if (value !== '1') {
        throw new Error('Redis read-back verification failed');
      }
    });
  }

  private checkMemory(): MemoryCheck {
    const mem = process.memoryUsage();
    const toMb = (bytes: number): number =>
      Math.round((bytes / 1024 / 1024) * 100) / 100;

    return {
      status: 'up',
      rssMb: toMb(mem.rss),
      heapUsedMb: toMb(mem.heapUsed),
      heapTotalMb: toMb(mem.heapTotal),
    };
  }

  private async measureCheck(
    name: string,
    fn: () => Promise<void>,
  ): Promise<DependencyCheck> {
    const start = Date.now();
    try {
      await this.withTimeout(fn(), HEALTH_CHECK_TIMEOUT_MS, name);
      return {
        status: 'up',
        latencyMs: Date.now() - start,
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unknown health check error';
      this.logger.warn(`Health check failed for ${name}: ${message}`);
      return {
        status: 'down',
        latencyMs: Date.now() - start,
        error: message,
      };
    }
  }

  private withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    label: string,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`${label} health check timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      promise
        .then((result) => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch((err: unknown) => {
          clearTimeout(timer);
          reject(err instanceof Error ? err : new Error(String(err)));
        });
    });
  }
}
