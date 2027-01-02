import { getHeapStatistics } from 'node:v8';
import { Controller, Get, Inject } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  MemoryHealthIndicator,
  PrismaHealthIndicator,
} from '@nestjs/terminus';
import { IPrismaService } from '@pingforce-monorepo/shared';

/**
 * Down only when the heap is close to what Node may use. A fixed 150 MB
 * answered 503 under normal load while about 2 GB was still available.
 */
export const HEAP_LIMIT_BYTES = Math.floor(
  getHeapStatistics().heap_size_limit * 0.9,
);

@Controller('health')
export class HealthController {
  constructor(
    private health: HealthCheckService,
    private db: PrismaHealthIndicator,
    @Inject('IPrismaService') private prisma: IPrismaService,
    private memory: MemoryHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.db.pingCheck('database', this.prisma as any),
      () => this.memory.checkHeap('memory_heap', HEAP_LIMIT_BYTES),
    ]);
  }
}
