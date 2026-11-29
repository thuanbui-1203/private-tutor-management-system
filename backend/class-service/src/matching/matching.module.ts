import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module';
import { EnrollmentsModule } from '../enrollments/enrollments.module';
import { StudentClient } from '../enrollments/student.client';
import { LearningRequestsController } from './matching.controller';
import { MatchingService } from './matching.service';

/** LearningRequests, matching and trials (docs/08 §4.2). */
@Module({
  imports: [ClassesModule, EnrollmentsModule],
  controllers: [LearningRequestsController],
  providers: [MatchingService, StudentClient],
})
export class MatchingModule {}
