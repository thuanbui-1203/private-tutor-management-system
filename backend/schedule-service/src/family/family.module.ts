import {
  Injectable,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { SessionsModule } from '../sessions/sessions.module';
import { FamilyAccess } from './family-access';
import { LeaveService } from './leave.service';
import { ReviewsService } from './reviews.service';

/** Leave requests and the confirmation window: what the Attendance sheet relies on. */
@Module({
  imports: [SessionsModule],
  providers: [FamilyAccess, LeaveService, ReviewsService],
  exports: [FamilyAccess, LeaveService, ReviewsService],
})
export class FamilyCoreModule {}

/** Hourly (C6): confirmations still open after 48 hours confirm themselves. */
@Injectable()
export class ReviewJobs implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReviewJobs.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly reviews: ReviewsService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    const run = () =>
      void this.reviews
        .autoConfirm()
        .then((n) => n && this.logger.log(`${n} confirmation(s) confirmed after 48h`))
        .catch((err) => this.logger.error(`autoConfirm failed: ${err.message}`));
    this.timer = setInterval(run, 60 * 60 * 1000);
    run();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }
}
