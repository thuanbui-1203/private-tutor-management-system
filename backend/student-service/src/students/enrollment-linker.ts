import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Messaging } from '@tms/common';
import { StudentsService } from './students.service';

/**
 * Consumes StudentEnrolled: the Class's Tutor now teaches the Student, so they may see them
 * (docs/08 P1). This replaces the single `students.tutor_id`.
 */
@Injectable()
export class EnrollmentLinker implements OnModuleInit {
  constructor(
    private readonly messaging: Messaging,
    private readonly students: StudentsService,
  ) {}

  onModuleInit(): Promise<void> {
    return this.messaging.subscribe('StudentEnrolled', (event, tx) =>
      this.students.onEnrolled(event, tx),
    );
  }
}
