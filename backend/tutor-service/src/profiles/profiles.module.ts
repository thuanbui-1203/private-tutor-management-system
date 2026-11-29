import { Module } from '@nestjs/common';
import { FILE_STORAGES, RtdbFileStorage } from '@tms/files';
import { DirectoryConsumers, DirectoryController } from '../directory/directory.controller';
import { DirectoryService } from '../directory/directory.service';
import { FilesService } from '../files/files.service';
import { LocationsController } from '../locations/locations';
import { MyProfileController, ReviewController } from './profiles.controller';
import { ProfilesService } from './profiles.service';

@Module({
  // LocationsController and DirectoryController first: their literal paths must win over
  // `tutors/:id`.
  controllers: [LocationsController, DirectoryController, MyProfileController, ReviewController],
  providers: [
    ProfilesService,
    DirectoryService,
    DirectoryConsumers,
    FilesService,
    // Newest first: new files go to the first one. Add an S3 storage here to move on (docs/07 §5).
    {
      provide: FILE_STORAGES,
      useFactory: () => [RtdbFileStorage.fromEnv('tutor-files')].filter(Boolean),
    },
  ],
})
export class ProfilesModule {}
