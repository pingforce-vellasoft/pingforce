import { Module } from '@nestjs/common';
import { LeaveController } from './leave.controller';
import { LeaveService } from './leave.service';
import { LeaveRepository } from './leave.repository';
import { LeaveYearService } from './leave-year.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [NotificationsModule],
  controllers: [LeaveController],
  providers: [LeaveService, LeaveRepository, LeaveYearService],
  exports: [LeaveService, LeaveYearService],
})
export class LeaveModule {}
