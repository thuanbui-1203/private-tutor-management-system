import { Injectable } from '@nestjs/common';
import { HttpError, InternalHttpClient } from '@tms/common';
import {
  InternalClassRosterResponse,
  InternalClassSessionsResponse,
  InternalStudentClassesResponse,
  InternalStudentAccessResponse,
  type StudentRelation,
} from '@tms/contracts';

/** class-service internal API (timeout 2 s, 2 retries, circuit breaker; docs/02 §1). */
@Injectable()
export class ClassClient {
  private readonly client = new InternalHttpClient(
    process.env.CLASS_SERVICE_URL ?? 'http://class-service:3003',
  );

  /** The Class and who joined it; null when class-service has no such Class. */
  async roster(classId: string): Promise<InternalClassRosterResponse | null> {
    try {
      return await this.client.get(
        `/internal/classes/${classId}/roster`,
        InternalClassRosterResponse,
      );
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) return null;
      throw err;
    }
  }

  /** Every Class the Student joined. */
  async classesOf(studentId: string): Promise<string[]> {
    const res = await this.client.get(
      `/internal/students/${studentId}/classes`,
      InternalStudentClassesResponse,
    );
    return res.classIds;
  }
}

/** schedule-service internal API. */
@Injectable()
export class ScheduleClient {
  private readonly client = new InternalHttpClient(
    process.env.SCHEDULE_SERVICE_URL ?? 'http://schedule-service:3004',
    { timeoutMs: 5_000 },
  );

  sessions(classId: string): Promise<InternalClassSessionsResponse> {
    return this.client.get(`/internal/classes/${classId}/sessions`, InternalClassSessionsResponse);
  }
}

/** student-service internal API. */
@Injectable()
export class StudentClient {
  private readonly client = new InternalHttpClient(
    process.env.STUDENT_SERVICE_URL ?? 'http://student-service:3002',
  );

  /** How `userId` relates to the Student (null = may not see it); throws when unavailable. */
  async relation(studentId: string, userId: string): Promise<StudentRelation | null> {
    try {
      const res = await this.client.get(
        `/internal/students/${studentId}/access?userId=${userId}`,
        InternalStudentAccessResponse,
      );
      return res.relation;
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) return null;
      throw err;
    }
  }
}
