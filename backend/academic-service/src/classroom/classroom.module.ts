import { Module } from '@nestjs/common';
import { FILE_STORAGES, RtdbFileStorage } from '@tms/files';
import { AccessService } from '../access/access.service';
import { ClassClient, ScheduleClient, StudentClient } from '../access/clients';
import { CopiesService } from '../access/copies.service';
import { FilesService } from '../files/files.service';
import { AssignmentsService } from './assignments.service';
import { ClassroomController, FilesController } from './classroom.controller';
import { ClassroomService } from './classroom.service';
import { ProgressService } from './progress.service';

@Module({
  controllers: [ClassroomController, FilesController],
  providers: [
    ClassClient,
    ScheduleClient,
    StudentClient,
    CopiesService,
    AccessService,
    FilesService,
    ClassroomService,
    AssignmentsService,
    ProgressService,
    // Newest first: new files go to the first one. Add an S3 storage here to move on (docs/07 §5).
    {
      provide: FILE_STORAGES,
      useFactory: () => [RtdbFileStorage.fromEnv('academic-files')].filter(Boolean),
    },
  ],
})
export class ClassroomModule {}
