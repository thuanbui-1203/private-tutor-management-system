import { Module } from '@nestjs/common';
import { ConfirmationsService } from '../family/confirmations.service';
import {
  ConfirmationsController,
  LeaveController,
  RatingsController,
} from '../family/family.controller';
import { FamilyCoreModule, ReviewJobs } from '../family/family.module';
import { SchedulesModule } from '../schedules/schedules.module';
import { SessionsModule } from '../sessions/sessions.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';

/**
 * Attendance, and around it what the family does (docs/08 §5.2): leave requests before a Session,
 * confirmation or dispute after it, ratings of the Tutor.
 */
@Module({
  imports: [SessionsModule, SchedulesModule, FamilyCoreModule],
  controllers: [AttendanceController, LeaveController, ConfirmationsController, RatingsController],
  providers: [AttendanceService, ConfirmationsService, ReviewJobs],
})
export class AttendanceModule {}
