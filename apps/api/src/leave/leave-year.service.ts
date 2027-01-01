import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LeaveRepository } from './leave.repository';

/**
 * Leave balances are stored per calendar year. Without this nobody could take
 * leave after New Year until an admin had entered every balance by hand. It
 * runs every night, not only on 1 January, so a missed run repairs itself.
 */
@Injectable()
export class LeaveYearService {
  private readonly logger = new Logger(LeaveYearService.name);

  constructor(private readonly repository: LeaveRepository) {}

  @Cron('10 0 * * *', { name: 'leave-open-year', timeZone: 'UTC' })
  async openCurrentYear(now: Date = new Date()): Promise<number> {
    const year = now.getUTCFullYear();
    const added = await this.repository.read().openYear(year);
    if (added > 0)
      this.logger.log(`Opened ${added} leave balances for ${year}`);
    return added;
  }
}
