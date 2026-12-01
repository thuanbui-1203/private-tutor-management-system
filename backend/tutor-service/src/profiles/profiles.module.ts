import {
  Injectable,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { FILE_STORAGES, RtdbFileStorage } from '@tms/files';
import { DirectoryConsumers, DirectoryController } from '../directory/directory.controller';
import { DirectoryService } from '../directory/directory.service';
import { FilesService } from '../files/files.service';
import { LocationsController } from '../locations/locations';
import { MyProfileController, ReviewController } from './profiles.controller';
import { ProfilesService } from './profiles.service';
import { MyViolationsController, ViolationsController } from '../violations/violations.controller';
import { ViolationsService } from '../violations/violations.service';
import { UpRankController } from '../uprank/uprank.controller';
import { UpRankService } from '../uprank/uprank.service';

/** Hourly (docs/11 §5): notes missing 24h after a Session; explanations 3 days overdue. */
@Injectable()
class ViolationJobs implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ViolationJobs.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly violations: ViolationsService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    const run = async () => {
      try {
        const notes = await this.violations.detectMissingNotes();
        const expired = await this.violations.expire();
        if (notes || expired) {
          this.logger.log(`${notes} NOTES_MISSING recorded, ${expired} penalty(ies) applied`);
        }
      } catch (err) {
        this.logger.error(`violation jobs failed: ${(err as Error).message}`);
      }
    };
    this.timer = setInterval(() => void run(), 60 * 60 * 1000);
    void run();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }
}

@Module({
  // LocationsController and DirectoryController first: their literal paths must win over
  // `tutors/:id`.
  // The violation and up-rank controllers before ReviewController too: `tutors/violations` and
  // `tutors/up-rank` are not ids.
  controllers: [
    LocationsController,
    DirectoryController,
    MyViolationsController,
    ViolationsController,
    UpRankController,
    MyProfileController,
    ReviewController,
  ],
  providers: [
    ProfilesService,
    DirectoryService,
    DirectoryConsumers,
    FilesService,
    ViolationsService,
    UpRankService,
    ViolationJobs,
    // Newest first: new files go to the first one. Add an S3 storage here to move on (docs/07 §5).
    {
      provide: FILE_STORAGES,
      useFactory: () => [RtdbFileStorage.fromEnv('tutor-files')].filter(Boolean),
    },
  ],
})
export class ProfilesModule {}
