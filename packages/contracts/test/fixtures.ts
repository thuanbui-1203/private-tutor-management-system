import type { EventData, EventType } from '../src';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const ids = {
  user: id(1),
  tutor: id(2),
  student: id(3),
  class: id(4),
  enrollment: id(5),
  session: id(6),
  session2: id(7),
  invoice: id(8),
  invitation: id(9),
  correlation: id(10),
};

const payer = { name: 'Nguyễn Thị Lan', email: 'lan@example.com', phone: '0901234567' };

/** One valid payload per event. Typed so that a new event without a fixture fails to compile. */
export const validData: { [K in EventType]: EventData<K> } = {
  UserRegistered: {
    userId: ids.user,
    email: 'student@example.com',
    role: 'STUDENT',
    selfRegistered: true,
    fullName: 'Trần Minh An',
    dob: '2010-04-12',
  },
  InvitationCreated: {
    invitationId: ids.invitation,
    userId: ids.user,
    email: 'parent@example.com',
    expiresAt: '2026-11-25T03:00:00Z',
  },
  StudentCreated: {
    studentId: ids.student,
    fullName: 'Trần Minh An',
    payerContact: payer,
  },
  StudentUpdated: {
    studentId: ids.student,
    fullName: 'Trần Minh An',
    payerContact: { name: 'Trần Minh An', phone: '0912345678' },
  },
  StudentStatusChanged: { studentId: ids.student, from: 'ACTIVE', to: 'PAUSED' },
  ClassCreated: {
    classId: ids.class,
    tutorId: ids.tutor,
    feeType: 'PER_SESSION',
    feeAmount: 200000,
    chargeAbsent: true,
    effectiveFrom: '2026-11',
    kind: 'REGULAR',
  },
  ClassUpdated: {
    classId: ids.class,
    tutorId: ids.tutor,
    feeType: 'MONTHLY',
    feeAmount: 1500000,
    chargeAbsent: false,
    effectiveFrom: '2026-12',
    kind: 'REGULAR',
  },
  ClassClosed: { classId: ids.class },
  StudentEnrolled: {
    enrollmentId: ids.enrollment,
    classId: ids.class,
    tutorId: ids.tutor,
    studentId: ids.student,
    studentName: 'Trần Minh An',
    feeType: 'MONTHLY',
    status: 'AWAITING_PAYMENT',
    joinedAt: '2026-11-18',
    classKind: 'REGULAR',
  },
  EnrollmentConfirmed: { enrollmentId: ids.enrollment, classId: ids.class, studentId: ids.student },
  EnrollmentSyncFailed: {
    enrollmentId: ids.enrollment,
    classId: ids.class,
    studentId: ids.student,
    error: 'roster update failed',
  },
  StudentWithdrawn: {
    enrollmentId: ids.enrollment,
    classId: ids.class,
    studentId: ids.student,
    reason: 'UNPAID',
  },
  SessionScheduled: {
    sessionId: ids.session,
    classId: ids.class,
    startAt: '2026-11-19T12:00:00Z',
    studentIds: [ids.student],
  },
  SessionCancelled: { sessionId: ids.session, reason: 'Giáo viên ốm', cancelledBy: ids.tutor },
  SessionRescheduled: {
    oldSessionId: ids.session,
    newSessionId: ids.session2,
    classId: ids.class,
    newStartAt: '2026-11-20T12:00:00Z',
    studentIds: [ids.student],
  },
  SessionChanged: {
    sessionId: ids.session,
    classId: ids.class,
    tutorId: ids.tutor,
    startAt: '2026-11-19T11:00:00Z',
    endAt: '2026-11-19T12:30:00Z',
    status: 'COMPLETED',
    presentStudentIds: [ids.student],
    startedAt: '2026-11-19T11:03:00Z',
    endedAt: '2026-11-19T12:29:00Z',
  },
  AttendanceRecorded: {
    sessionId: ids.session,
    studentId: ids.student,
    classId: ids.class,
    status: 'PRESENT',
    date: '2026-11-19',
  },
  AttendanceCorrected: {
    sessionId: ids.session,
    studentId: ids.student,
    classId: ids.class,
    date: '2026-11-19',
    oldStatus: 'ABSENT',
    newStatus: 'EXCUSED',
  },
  SessionNotesRecorded: { sessionId: ids.session, classId: ids.class },
  SessionReviewChanged: { sessionId: ids.session, classId: ids.class, status: 'DISPUTED' },
  LeaveRequestChanged: {
    leaveRequestId: ids.invitation,
    sessionId: ids.session,
    classId: ids.class,
    studentId: ids.student,
    status: 'PENDING_PARENT',
    late: false,
    sessionStartAt: '2026-11-20T12:00:00Z',
    changedAt: '2026-11-18T08:00:00Z',
  },
  SessionConfirmationChanged: {
    confirmationId: ids.invitation,
    sessionId: ids.session,
    classId: ids.class,
    studentId: ids.student,
    status: 'DISPUTED',
    dueAt: '2026-11-22T12:00:00Z',
    changedAt: '2026-11-20T14:00:00Z',
  },
  PriceListChanged: {
    prices: [
      {
        id: ids.invitation,
        subject: 'Toán',
        gradeFrom: 6,
        gradeTo: 9,
        mode: 'OFFLINE',
        feeType: 'PER_SESSION',
        amount: 250000,
        effectiveFrom: '2026-12-01',
      },
    ],
  },
  TutorRatingApproved: {
    ratingId: ids.invitation,
    tutorId: ids.tutor,
    score: 5,
    comment: 'Thầy giảng dễ hiểu',
    month: '2026-11',
  },
  GradeRecorded: { studentId: ids.student, classId: ids.class, type: 'QUIZ', score: 8.5 },
  InvoiceIssued: {
    invoiceId: ids.invoice,
    kind: 'ENROLLMENT',
    studentId: ids.student,
    enrollmentId: ids.enrollment,
    period: '2026-11',
    total: 750000,
    dueDate: '2026-11-25',
  },
  PaymentReceived: {
    invoiceId: ids.invoice,
    invoiceKind: 'MONTHLY',
    amount: 500000,
    method: 'BANK_TRANSFER',
    invoiceStatus: 'PARTIALLY_PAID',
  },
  InvoiceOverdue: { invoiceId: ids.invoice, daysOverdue: 5 },
  TutorStatusChanged: { tutorId: ids.tutor, from: 'SUBMITTED', to: 'VERIFIED' },
  TutorContactChanged: {
    tutorId: ids.tutor,
    fullName: 'Trần Thị Bình',
    phone: '0912345678',
    provinceCode: 1,
  },
  FamilyContactChanged: {
    userId: ids.user,
    role: 'PARENT',
    fullName: 'Nguyễn Thị Lan',
    phone: '0901234567',
    provinceCode: null,
  },
  TutorRankChanged: {
    tutorId: ids.tutor,
    from: 'C',
    to: 'TC',
    code: 'GS.TC.26123',
    effectiveFrom: '2027-01',
  },
  ClassPayRateSet: {
    classId: ids.class,
    tutorId: ids.tutor,
    ratePerHour: 60_000,
    setBy: ids.user,
    effectiveFrom: '2026-12-01',
  },
  TutorRecruitmentChanged: {
    tutorId: ids.tutor,
    stage: 'INVITED',
    fullName: 'Trần Thị Bình',
    invitation: {
      interviewAt: '2027-01-05T02:00:00.000Z',
      trialAt: '2027-01-06T02:00:00.000Z',
      online: false,
      place: '12 Lê Lợi, Quận 1, TP Hồ Chí Minh',
      trialSubject: 'Toán',
      note: null,
    },
    reason: null,
    code: null,
  },
  HomeworkGradingOverdue: {
    homeworkId: id(11),
    classId: ids.class,
    tutorId: ids.tutor,
    title: 'Bài tập phân số',
    dueAt: '2026-11-20T16:59:00.000Z',
    ungraded: 2,
  },
  TutorPenaltyApplied: {
    violationId: id(12),
    tutorId: ids.tutor,
    type: 'LATE_START',
    occurrence: 2,
    amount: 25_000,
    period: '2026-12',
    date: '2026-12-03',
    classId: ids.class,
  },
  ClassTutorChanged: {
    classId: ids.class,
    fromTutorId: ids.tutor,
    toTutorId: id(13),
    changedBy: ids.user,
  },
};

/** One payload per event that breaks its contract, with the reason. */
export const invalidData: { [K in EventType]: { reason: string; data: unknown } } = {
  UserRegistered: {
    reason: 'dob is not an ISO date',
    data: { ...validData.UserRegistered, dob: '12/04/2010' },
  },
  InvitationCreated: {
    reason: 'expiresAt is not an ISO datetime',
    data: { ...validData.InvitationCreated, expiresAt: '25/11/2026' },
  },
  StudentCreated: {
    reason: 'payer contact has neither email nor phone',
    data: { ...validData.StudentCreated, payerContact: { name: 'Lan' } },
  },
  StudentUpdated: {
    reason: 'studentId is not a UUID (e.g. a Firebase uid)',
    data: { ...validData.StudentUpdated, studentId: 'Xk2a9FbQ1sR7firebaseUid' },
  },
  StudentStatusChanged: {
    reason: 'from equals to',
    data: { ...validData.StudentStatusChanged, to: 'ACTIVE' },
  },
  ClassCreated: {
    reason: 'fee is not a whole number of VND',
    data: { ...validData.ClassCreated, feeAmount: 199999.5 },
  },
  ClassUpdated: {
    reason: 'chargeAbsent missing',
    data: { ...validData.ClassUpdated, chargeAbsent: undefined },
  },
  ClassClosed: { reason: 'classId missing', data: {} },
  StudentEnrolled: {
    reason: 'MONTHLY enrollment published as ACTIVE (BR-CL-07)',
    data: { ...validData.StudentEnrolled, status: 'ACTIVE' },
  },
  EnrollmentConfirmed: {
    reason: 'enrollmentId missing',
    data: { classId: ids.class, studentId: ids.student },
  },
  EnrollmentSyncFailed: {
    reason: 'empty error',
    data: { ...validData.EnrollmentSyncFailed, error: '' },
  },
  StudentWithdrawn: {
    reason: 'unknown withdraw reason',
    data: { ...validData.StudentWithdrawn, reason: 'EXPELLED' },
  },
  SessionScheduled: {
    reason: 'duplicate student ids',
    data: { ...validData.SessionScheduled, studentIds: [ids.student, ids.student] },
  },
  SessionCancelled: {
    reason: 'empty reason',
    data: { ...validData.SessionCancelled, reason: '' },
  },
  SessionRescheduled: {
    reason: 'old and new session are the same',
    data: { ...validData.SessionRescheduled, newSessionId: ids.session },
  },
  SessionChanged: {
    reason: 'ends before it starts',
    data: { ...validData.SessionChanged, endAt: '2026-11-19T10:00:00Z' },
  },
  AttendanceRecorded: {
    reason: 'unknown attendance status',
    data: { ...validData.AttendanceRecorded, status: 'SICK' },
  },
  AttendanceCorrected: {
    reason: 'old and new status are the same',
    data: { ...validData.AttendanceCorrected, newStatus: 'ABSENT' },
  },
  SessionNotesRecorded: { reason: 'classId missing', data: { sessionId: ids.session } },
  SessionReviewChanged: {
    reason: 'unknown review status',
    data: { ...validData.SessionReviewChanged, status: 'CONFIRMED' },
  },
  LeaveRequestChanged: {
    reason: 'unknown leave status',
    data: { ...validData.LeaveRequestChanged, status: 'APPROVED' },
  },
  SessionConfirmationChanged: {
    reason: 'dueAt not an instant',
    data: { ...validData.SessionConfirmationChanged, dueAt: '2026-11-22' },
  },
  PriceListChanged: {
    reason: 'zero amount',
    data: { prices: [{ ...validData.PriceListChanged.prices[0], amount: 0 }] },
  },
  TutorRatingApproved: {
    reason: 'score above 5',
    data: { ...validData.TutorRatingApproved, score: 6 },
  },
  GradeRecorded: {
    reason: 'score above 10',
    data: { ...validData.GradeRecorded, score: 11 },
  },
  InvoiceIssued: {
    reason: 'ENROLLMENT invoice without enrollmentId',
    data: { ...validData.InvoiceIssued, enrollmentId: undefined },
  },
  PaymentReceived: {
    reason: 'zero amount',
    data: { ...validData.PaymentReceived, amount: 0 },
  },
  InvoiceOverdue: {
    reason: 'daysOverdue is zero',
    data: { ...validData.InvoiceOverdue, daysOverdue: 0 },
  },
  TutorStatusChanged: {
    reason: 'from and to are the same',
    data: { ...validData.TutorStatusChanged, from: 'VERIFIED' },
  },
  TutorContactChanged: {
    reason: 'phone is not 10 digits',
    data: { ...validData.TutorContactChanged, phone: '+84 912 345 678' },
  },
  FamilyContactChanged: {
    reason: 'a Tutor is not family',
    data: { ...validData.FamilyContactChanged, role: 'TUTOR' },
  },
  TutorRankChanged: {
    reason: 'the code does not follow GS.<rank>.<YYXXX>',
    data: { ...validData.TutorRankChanged, code: 'GS.X.1' },
  },
  ClassPayRateSet: {
    reason: 'a zero rate',
    data: { ...validData.ClassPayRateSet, ratePerHour: 0 },
  },
  TutorRecruitmentChanged: {
    reason: 'HIRED without the code',
    data: { ...validData.TutorRecruitmentChanged, stage: 'HIRED', invitation: null },
  },
  HomeworkGradingOverdue: {
    reason: 'nothing ungraded',
    data: { ...validData.HomeworkGradingOverdue, ungraded: 0 },
  },
  TutorPenaltyApplied: {
    reason: 'a zero penalty is never published',
    data: { ...validData.TutorPenaltyApplied, amount: 0 },
  },
  ClassTutorChanged: {
    reason: 'the same Tutor',
    data: { ...validData.ClassTutorChanged, toTutorId: ids.tutor },
  },
};
