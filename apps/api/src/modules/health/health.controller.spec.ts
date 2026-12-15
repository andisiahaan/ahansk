import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from './health.controller';
import { HealthService, type HealthReport } from './health.service';

describe('HealthController', () => {
  let controller: HealthController;
  let healthServiceMock: { check: jest.Mock };

  const healthyReport: HealthReport = {
    status: 'healthy',
    version: '1.0.0',
    uptime: 42,
    timestamp: '2026-12-15T09:00:00.000Z',
    checks: {
      database: { status: 'up', latencyMs: 2 },
      redis: { status: 'up', latencyMs: 1 },
      memory: { status: 'up', rssMb: 80, heapUsedMb: 40, heapTotalMb: 60 },
    },
  };

  beforeEach(async () => {
    healthServiceMock = {
      check: jest.fn().mockResolvedValue(healthyReport),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: HealthService, useValue: healthServiceMock }],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('should return health report when healthy', async () => {
    const result = await controller.check();
    expect(result).toEqual(healthyReport);
  });

  it('should throw ServiceUnavailableException when a dependency is down', async () => {
    healthServiceMock.check.mockResolvedValueOnce({
      ...healthyReport,
      status: 'unhealthy',
      checks: {
        ...healthyReport.checks,
        database: { status: 'down', latencyMs: 10, error: 'DB down' },
      },
    });

    await expect(controller.check()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
