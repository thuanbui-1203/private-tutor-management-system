import { Module } from '@nestjs/common';
import { FamilyController, ParentSelfController } from '../family/family.controller';
import { FamilyService } from '../family/family.service';
import { InternalLearnerController, LearnerController } from '../learner/learner.controller';
import { LearnerService } from '../learner/learner.service';
import { ClassServiceCurrentTutors, CurrentTutors } from './class.client';
import { EnrollmentLinker } from './enrollment-linker';
import { IdentityClient } from './identity.client';
import { ParentsService } from './parents.service';
import {
  InternalStudentsController,
  InternalTutorPayersController,
  ParentsController,
  StudentsController,
} from './students.controller';
import { StudentsService } from './students.service';
import { UserLinker } from './user-linker';

@Module({
  controllers: [
    StudentsController,
    // Before ParentsController, so /parents/me is never read as a Parent id.
    ParentSelfController,
    ParentsController,
    FamilyController,
    LearnerController,
    InternalLearnerController,
    InternalStudentsController,
    InternalTutorPayersController,
  ],
  providers: [
    StudentsService,
    ParentsService,
    FamilyService,
    LearnerService,
    IdentityClient,
    UserLinker,
    EnrollmentLinker,
    { provide: CurrentTutors, useClass: ClassServiceCurrentTutors },
  ],
  exports: [StudentsService],
})
export class StudentsModule {}
