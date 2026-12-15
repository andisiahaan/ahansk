import { Test, TestingModule } from '@nestjs/testing';
import { HealthService } from './health.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CacheService } from '../../infrastructure/cache/cache.service';

describe('HealthService', () => {
  let service: HealthService;
  let prismaMock: { $queryRaw: jest.Mock };
  let cacheMock: { set: jest.Mock; get: jest.Mock };

  beforeEach(async () => {
    prismaMock = {
      $queryRaw: jest.fn().mockResolvedValue([{ '1': 1 }]),
    };
    cacheMock = {
      set: jest.fn().mockResolvedValue(undefined),
      get: jest.fn().mockResolvedValue('1'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HealthService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: CacheService, useValue: cacheMock },
      ],
    }).compile();

    service = module.get<HealthService>(HealthService);
  });

  it('should return healthy status when database and redis are up', async () => {
    const report = await service.check();

    expect(report.status).toBe('healthy');
    expect(report.checks.database.status).toBe('up');
    expect(report.checks.redis.status).toBe('up');
    expect(report.checks.memory.status).toBe('up');
    expect(typeof report.uptime).toBe('number');
    expect(typeof report.timestamp).toBe('string');
  });

  it('should return unhealthy status when database fails', async () => {
    prismaMock.$queryRaw.mockRejectedValueOnce(new Error('Connection refused'));

    const report = await service.check();

    expect(report.status).toBe('unhealthy');
    expect(report.checks.database.status).toBe('down');
    expect(report.checks.database.error).toBe('Connection refused');
    expect(report.checks.redis.status).toBe('up');
  });

  it('should return unhealthy status when redis read-back fails', async () => {
    cacheMock.get.mockResolvedValueOnce(undefined);

    const report = await service.check();

    expect(report.status).toBe('unhealthy');
    expect(report.checks.database.status).toBe('up');
    expect(report.checks.redis.status).toBe('down');
    expect(report.checks.redis.error).toBe(
      'Redis read-back verification failed',
    );
  });
});
