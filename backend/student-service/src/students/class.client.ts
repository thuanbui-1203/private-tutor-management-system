import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { HttpError, InternalHttpClient } from '@tms/common';
import { InternalStudentTutorsResponse } from '@tms/contracts';

/**
 * Who teaches a Student right now: the Tutors of the Classes where they have a live Enrollment
 * (docs/08 P1). The `tutor_students` copy answers who may *see* a Student (it keeps history);
 * a Tutor *changing* a centre Student is checked against class-service itself, so a Tutor who
 * no longer teaches them, or who shares them with another Tutor, is never let through by a
 * stale copy.
 */
export abstract class CurrentTutors {
  abstract of(studentId: string): Promise<string[]>;
}

/** Calls class-service `GET /internal/students/{id}/tutors` (timeout, retries, breaker). */
@Injectable()
export class ClassServiceCurrentTutors extends CurrentTutors {
  private readonly client = new InternalHttpClient(
    process.env.CLASS_SERVICE_URL ?? 'http://class-service:3003',
  );

  async of(studentId: string): Promise<string[]> {
    try {
      const res = await this.client.get(
        `/internal/students/${studentId}/tutors`,
        InternalStudentTutorsResponse,
      );
      return res.tutorIds;
    } catch (err) {
      // Fail closed: without the answer a Tutor's change is refused, Admin and Staff never ask.
      throw new ServiceUnavailableException(
        `cannot check who teaches this Student now: ${err instanceof HttpError ? err.status : 'class-service unavailable'}`,
      );
    }
  }
}
