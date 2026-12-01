import {
  deadLetterQueueName,
  DEAD_LETTER_EXCHANGE,
  EVENTS_EXCHANGE,
  InternalClassRosterResponse,
  InternalClassSessionsResponse,
  InternalCreateInvitationRequest,
  InternalStudentClassesResponse,
  InternalCreateInvitationResponse,
  InternalFamilyInvitationRequest,
  InternalOpenClassesResponse,
  InternalOpenInvoicesResponse,
  InternalStudentResponse,
  InternalStudentTutorsResponse,
  queueName,
} from '../src';
import { ids } from './fixtures';

describe('RabbitMQ naming (docs/02-cac-service.md §10)', () => {
  it('uses the documented exchanges', () => {
    expect(EVENTS_EXCHANGE).toBe('tms.events');
    expect(DEAD_LETTER_EXCHANGE).toBe('tms.dlx');
  });

  it('names queues <service>.<event> in kebab case', () => {
    expect(queueName('billing', 'AttendanceRecorded')).toBe('billing.attendance-recorded');
    expect(queueName('class', 'EnrollmentSyncFailed')).toBe('class.enrollment-sync-failed');
    expect(deadLetterQueueName('billing')).toBe('billing.dlq');
  });
});

describe('internal API DTOs', () => {
  const roundTrip = <T>(schema: { parse: (v: unknown) => T }, value: T) =>
    expect(schema.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);

  it('student lookup', () => {
    roundTrip(InternalStudentResponse, {
      id: ids.student,
      fullName: 'Trần Minh An',
      status: 'ACTIVE',
      payerContact: { name: 'Nguyễn Thị Lan', email: 'lan@example.com' },
      guardianRequired: true,
      minor: true,
      paidEnrollmentBlock: 'GUARDIAN_REQUIRED',
    });
    // An older student-service does not say: never block an enrollment by accident, and never
    // treat the Student as a minor who sends proposals (docs/08 §4.1).
    const older = InternalStudentResponse.parse({
      id: ids.student,
      fullName: 'An',
      status: 'ACTIVE',
      payerContact: { name: 'Lan', phone: '0901234567' },
    });
    expect(older.guardianRequired).toBe(false);
    expect(older.minor).toBe(false);
    expect(older.paidEnrollmentBlock).toBeNull();
    expect(
      InternalStudentResponse.safeParse({ id: ids.student, fullName: 'An', status: 'ACTIVE' })
        .success,
    ).toBe(false);
    // A Student belongs to the centre (docs/08 C9): the lookup no longer names a Tutor.
    expect(
      InternalStudentResponse.parse({
        id: ids.student,
        fullName: 'An',
        tutorId: ids.tutor,
        status: 'ACTIVE',
        payerContact: { name: 'Lan', phone: '0901234567' },
      }),
    ).not.toHaveProperty('tutorId');
  });

  it('open classes of a Tutor', () => {
    roundTrip(InternalOpenClassesResponse, { tutorId: ids.tutor, classIds: [ids.class] });
    expect(InternalOpenClassesResponse.safeParse({ tutorId: ids.tutor }).success).toBe(false);
  });

  it('Tutors who teach a Student now', () => {
    roundTrip(InternalStudentTutorsResponse, { studentId: ids.student, tutorIds: [ids.tutor] });
    roundTrip(InternalStudentTutorsResponse, { studentId: ids.student, tutorIds: [] });
    expect(InternalStudentTutorsResponse.safeParse({ studentId: ids.student }).success).toBe(false);
    expect(
      InternalStudentTutorsResponse.safeParse({ studentId: ids.student, tutorIds: ['x'] }).success,
    ).toBe(false);
  });

  it('open invoices of a Student', () => {
    roundTrip(InternalOpenInvoicesResponse, { studentId: ids.student, invoiceIds: [] });
    expect(
      InternalOpenInvoicesResponse.safeParse({ studentId: 'not-a-uuid', invoiceIds: [] }).success,
    ).toBe(false);
  });

  it('invitation creation only invites Parents and Students', () => {
    roundTrip(InternalCreateInvitationRequest, {
      email: 'parent@example.com',
      fullName: 'Nguyễn Thị Lan',
      role: 'PARENT',
      invitedBy: ids.tutor,
    });
    expect(
      InternalCreateInvitationRequest.safeParse({
        email: 'x@example.com',
        fullName: 'X',
        role: 'ADMIN',
        invitedBy: ids.tutor,
      }).success,
    ).toBe(false);
    roundTrip(InternalCreateInvitationResponse, {
      invitationId: ids.invitation,
      userId: ids.user,
      expiresAt: '2026-11-25T03:00:00Z',
    });
  });

  it('family link e-mail carries a 6-digit code and a known direction', () => {
    const mail = {
      to: 'parent@example.com',
      direction: 'STUDENT_INVITES_GUARDIAN' as const,
      inviterName: 'Trần Minh An',
      studentName: 'Trần Minh An',
      linkId: ids.invitation,
      code: '042917',
      expiresAt: '2026-11-25T03:00:00Z',
    };
    roundTrip(InternalFamilyInvitationRequest, mail);
    expect(InternalFamilyInvitationRequest.safeParse({ ...mail, code: '42917' }).success).toBe(
      false,
    );
    expect(
      InternalFamilyInvitationRequest.safeParse({ ...mail, direction: 'TUTOR_INVITES' }).success,
    ).toBe(false);
  });

  it('class roster and Sessions for academic-service (docs/08 §5.1)', () => {
    roundTrip(InternalClassRosterResponse, {
      classId: ids.class,
      tutorId: ids.tutor,
      kind: 'REGULAR',
      open: true,
      members: [
        { studentId: ids.student, studentName: 'An', joinedAt: '2026-11-01', leftAt: null },
      ],
    });
    roundTrip(InternalClassSessionsResponse, {
      classId: ids.class,
      sessions: [
        {
          sessionId: ids.session,
          startAt: '2026-11-03T11:00:00.000Z',
          endAt: '2026-11-03T12:30:00.000Z',
          status: 'COMPLETED',
        },
      ],
      attendance: [
        { sessionId: ids.session, studentId: ids.student, status: 'LATE', date: '2026-11-03' },
      ],
    });
    roundTrip(InternalStudentClassesResponse, { studentId: ids.student, classIds: [ids.class] });
    expect(
      InternalClassSessionsResponse.safeParse({
        classId: ids.class,
        sessions: [],
        attendance: [{ sessionId: ids.session, studentId: ids.student, status: 'GONE' }],
      }).success,
    ).toBe(false);
  });
});

describe('student access DTO', () => {
  it('round-trips and allows a null relation', async () => {
    const { InternalStudentAccessResponse } = await import('../src');
    const value = {
      studentId: ids.student,
      userId: ids.user,
      relation: 'secondary-parent' as const,
      isPayer: false,
      addedRecord: false,
      minor: false,
    };
    expect(InternalStudentAccessResponse.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);
    // An older student-service without the flags never grants Payer or Tutor rights.
    const withoutFlag = { studentId: value.studentId, userId: value.userId, relation: 'self' };
    expect(InternalStudentAccessResponse.parse(withoutFlag).isPayer).toBe(false);
    expect(InternalStudentAccessResponse.parse(withoutFlag).addedRecord).toBe(false);
    expect(InternalStudentAccessResponse.parse(withoutFlag).minor).toBe(false);
    expect(InternalStudentAccessResponse.safeParse({ ...value, isPayer: 'yes' }).success).toBe(
      false,
    );
    expect(InternalStudentAccessResponse.parse({ ...value, relation: null }).relation).toBeNull();
    expect(InternalStudentAccessResponse.safeParse({ ...value, relation: 'admin' }).success).toBe(
      false,
    );
  });
});
