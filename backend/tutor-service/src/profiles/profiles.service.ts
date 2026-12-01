import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  currentPeriod,
  enqueueEvent,
  nextPeriod,
  recordChange,
  todayInVietnam,
  type AuthUser,
  type SqlExecutor,
} from '@tms/common';
import {
  isCentreRole,
  nextRank,
  pickCodeNumber,
  provinceCodesMatching,
  recruitmentNext,
  recruitmentRefusal,
  tutorCode,
  yearDigits,
  type RecruitmentAction,
} from '@tms/contracts';
import type {
  Prisma,
  ProfileStatus,
  Recruitment,
  RecruitmentStage,
  TutorRank,
} from '../generated/prisma/client';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CredentialInput,
  InviteInput,
  ProfileInput,
  ResultInput,
  ReviewInput,
} from './schemas';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;

/** Personal fields of a profile or credential on top of @tms/common's PERSONAL_FIELDS. */
const PERSONAL = ['number', 'school', 'gpa', 'bio'];
/** Fields that say who the Tutor is: changing them on a VERIFIED profile needs a new review. */
const IDENTITY = ['kind', 'displayName', 'school', 'schoolCountry'] as const;

const FULL = {
  credentials: { include: { file: true }, orderBy: { createdAt: 'asc' } },
  subjects: { orderBy: { createdAt: 'asc' } },
  areas: true,
  availability: { orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }] },
  reviews: { orderBy: { createdAt: 'desc' } },
  codes: { orderBy: { createdAt: 'desc' } },
  recruitment: true,
} satisfies Prisma.TutorProfileInclude;
type Full = Prisma.TutorProfileGetPayload<{ include: typeof FULL }>;

/** Profiles waiting for a review: SUBMITTED, or VERIFIED with new items to check. */
const WAITING = {
  OR: [
    { status: 'SUBMITTED' },
    {
      status: 'VERIFIED',
      submittedAt: { not: null },
      OR: [
        { credentials: { some: { status: 'PENDING' } } },
        { subjects: { some: { status: 'PENDING' } } },
      ],
    },
  ],
} satisfies Prisma.TutorProfileWhereInput;

const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
const dateOnly = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/** BR-TU-06: an expired credential is no longer counted as verified. */
const credentialStatus = (c: { status: string; expiresOn: Date | null }, today: string) =>
  c.status === 'VERIFIED' && c.expiresOn && dateOnly(c.expiresOn)! < today ? 'EXPIRED' : c.status;

/** Where the invitation takes place when the Admin types none (docs/11 §4). */
export const centreAddress = () =>
  process.env.CENTRE_ADDRESS?.trim() || 'Văn phòng trung tâm TimGiaSu';

/** Hired: through recruitment, or verified before it existed (it then has a code). */
export const isHired = (p: { codeNumber: string | null; recruitment: Recruitment | null }) =>
  p.codeNumber !== null || p.recruitment?.stage === 'HIRED';

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** The recruitment as the Tutor sees it; the centre also reads the Admin's notes. */
export function recruitmentView(r: Recruitment | null, admin: boolean) {
  if (!r) return null;
  return {
    stage: r.stage,
    appliedAt: r.appliedAt.toISOString(),
    cvPassedAt: iso(r.cvPassedAt),
    invitation: r.invitedAt
      ? {
          interviewAt: iso(r.interviewAt),
          trialAt: iso(r.trialAt),
          online: r.online,
          place: r.place,
          trialSubject: r.trialSubject,
          note: r.inviteNote,
          invitedAt: iso(r.invitedAt),
        }
      : null,
    interviewResult: r.interviewResult,
    trialResult: r.trialResult,
    decidedAt: iso(r.decidedAt),
    ...(admin && {
      cvNote: r.cvNote,
      interviewNote: r.interviewNote,
      trialNote: r.trialNote,
      interviewRecordedAt: iso(r.interviewRecordedAt),
      trialRecordedAt: iso(r.trialRecordedAt),
    }),
  };
}

/** `GS.<rank>.<YYXXX>` once hired, else null (docs/11 §2). */
export const codeOf = (p: { rank: TutorRank | null; codeNumber: string | null }) =>
  p.rank && p.codeNumber ? tutorCode(p.rank, p.codeNumber) : null;

/** The profile as its owner and the centre see it (`reviews`, code history: centre only). */
export function view(p: Full, admin: boolean) {
  const today = todayInVietnam();
  return {
    tutorId: p.tutorId,
    status: p.status,
    rank: p.rank,
    code: codeOf(p),
    hiredAt: p.hiredAt?.toISOString() ?? null,
    rankChangedAt: p.rankChangedAt?.toISOString() ?? null,
    recruitment: recruitmentView(p.recruitment, admin),
    kind: p.kind,
    displayName: p.displayName,
    bio: p.bio,
    school: p.school,
    schoolCountry: p.schoolCountry,
    reportedToPrincipal: p.reportedToPrincipal,
    noOwnPupils: p.noOwnPupils,
    gpa: p.gpa === null ? null : Number(p.gpa),
    gpaScale: p.gpaScale === null ? null : Number(p.gpaScale),
    transcriptPublic: p.transcriptPublic,
    phone: p.phone,
    provinceCode: p.provinceCode,
    submittedAt: p.submittedAt?.toISOString() ?? null,
    verifiedAt: p.verifiedAt?.toISOString() ?? null,
    credentials: p.credentials.map((c) => ({
      id: c.id,
      kind: c.kind,
      title: c.title,
      issuer: c.issuer,
      country: c.country,
      number: c.number,
      score: c.score,
      issuedOn: dateOnly(c.issuedOn),
      expiresOn: dateOnly(c.expiresOn),
      status: credentialStatus(c, today),
      reviewNote: c.reviewNote,
      file: c.file && { name: c.file.name, mime: c.file.mime, size: c.file.size },
    })),
    subjects: p.subjects.map((s) => ({
      id: s.id,
      subject: s.subject,
      gradeFrom: s.gradeFrom,
      gradeTo: s.gradeTo,
      suggestedFee: s.suggestedFee,
      status: s.status,
      reviewNote: s.reviewNote,
    })),
    areas: p.areas.map(({ kind, provinceCode, wardCode, country, city, timezone }) => ({
      kind,
      provinceCode,
      wardCode,
      country,
      city,
      timezone,
    })),
    availability: p.availability.map(({ weekday, startTime, endTime, timezone }) => ({
      weekday,
      startTime,
      endTime,
      timezone,
    })),
    ...(admin && {
      reviews: p.reviews.map((r) => ({
        decision: r.decision,
        reason: r.reason,
        reviewerId: r.reviewerId,
        createdAt: r.createdAt.toISOString(),
      })),
      codeHistory: p.codes.map((c) => ({
        code: c.code,
        rank: c.rank,
        change: c.change,
        payFrom: c.payFrom,
        changedBy: c.changedBy,
        reason: c.reason,
        createdAt: c.createdAt.toISOString(),
      })),
    }),
  };
}

/** How many times a code is drawn again when another hire took the same number meanwhile. */
const CODE_ATTEMPTS = 5;

const subjectKey = (s: { subject: string; gradeFrom: number | null; gradeTo: number | null }) =>
  `${s.subject.toLowerCase()}|${s.gradeFrom}|${s.gradeTo}`;

/** Tutor profiles and their verification by an Admin (docs/07 §2). */
@Injectable()
export class ProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) {}

  private load(db: Tx | PrismaService, tutorId: string): Promise<Full | null> {
    return db.tutorProfile.findUnique({ where: { tutorId }, include: FULL });
  }

  /** The caller's profile, created as a DRAFT at the first visit. */
  async mine(actor: AuthUser): Promise<Full> {
    await this.prisma.tutorProfile.upsert({
      where: { tutorId: actor.id },
      create: { tutorId: actor.id },
      update: {},
    });
    return (await this.load(this.prisma, actor.id))!;
  }

  /** Locks the profile row for this transaction and checks it may be edited now. */
  private async editable(tx: Tx, tutorId: string): Promise<Full> {
    await tx.$executeRawUnsafe(
      'SELECT 1 FROM tutor_profiles WHERE tutor_id = $1::uuid FOR UPDATE',
      tutorId,
    );
    const p = await this.load(tx, tutorId);
    if (!p) throw new NotFoundException('open your profile first');
    if (p.status === 'SUBMITTED') {
      throw new ConflictException('the profile is being reviewed; wait for the decision');
    }
    if (p.status === 'REJECTED' || p.status === 'SUSPENDED') {
      throw new ConflictException(`a ${p.status} profile cannot be changed`);
    }
    return p;
  }

  /**
   * PUT /tutors/me. Subjects already reviewed keep their status; new ones wait for review.
   * Changing who the Tutor is (kind, name, school) on a VERIFIED profile sends it back for review.
   */
  async save(actor: AuthUser, input: ProfileInput): Promise<Full> {
    const { subjects, areas, availability, ...fields } = input;
    const keys = new Set<string>();
    for (const s of subjects) {
      if (keys.has(subjectKey(s)))
        throw new UnprocessableEntityException(`${s.subject} is listed twice`);
      keys.add(subjectKey(s));
    }
    await this.mine(actor);
    return this.prisma.$transaction(async (tx) => {
      const before = await this.editable(tx, actor.id);
      const reidentified =
        before.status === 'VERIFIED' && IDENTITY.some((k) => (before[k] ?? null) !== fields[k]);
      const existing = new Map(before.subjects.map((s) => [subjectKey(s), s]));
      await tx.tutorSubject.deleteMany({
        where: {
          tutorId: actor.id,
          id: { notIn: subjects.flatMap((s) => existing.get(subjectKey(s))?.id ?? []) },
        },
      });
      for (const s of subjects) {
        const kept = existing.get(subjectKey(s));
        if (kept) {
          await tx.tutorSubject.update({
            where: { id: kept.id },
            data: { suggestedFee: s.suggestedFee },
          });
        } else {
          await tx.tutorSubject.create({ data: { ...s, tutorId: actor.id } });
        }
      }
      await tx.serviceArea.deleteMany({ where: { tutorId: actor.id } });
      await tx.serviceArea.createMany({ data: areas.map((a) => ({ ...a, tutorId: actor.id })) });
      await tx.availability.deleteMany({ where: { tutorId: actor.id } });
      await tx.availability.createMany({
        data: availability.map((a) => ({ ...a, tutorId: actor.id })),
      });
      await tx.tutorProfile.update({
        where: { tutorId: actor.id },
        data: {
          ...fields,
          ...(reidentified && { status: 'SUBMITTED', submittedAt: new Date() }),
        },
      });
      if (reidentified) await this.statusChanged(tx, actor.id, 'VERIFIED', 'SUBMITTED');
      const after = (await this.load(tx, actor.id))!;
      if (
        before.displayName !== after.displayName ||
        before.phone !== after.phone ||
        before.provinceCode !== after.provinceCode
      ) {
        // identity-service copies it onto the account, for the Admin's lists (docs/11 S1).
        await enqueueEvent(exec(tx), 'TutorContactChanged', {
          tutorId: actor.id,
          fullName: after.displayName,
          phone: after.phone,
          provinceCode: after.provinceCode,
          code: codeOf(after),
        });
      }
      await recordChange(exec(tx), {
        action: 'tutor-profile.save',
        entityType: 'TutorProfile',
        entityId: actor.id,
        before: view(before, false),
        after: view(after, false),
        personal: PERSONAL,
      });
      return after;
    });
  }

  /** POST /tutors/me/credentials: the file is stored first, then the credential that points to it. */
  async addCredential(actor: AuthUser, input: CredentialInput): Promise<Full> {
    await this.mine(actor);
    await this.prisma.$transaction((tx) => this.editable(tx, actor.id)); // fail before uploading
    const file = await this.files.upload(actor.id, input.file);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.editable(tx, actor.id);
        const { issuedOn, expiresOn, kind, title, issuer, country, number, score } = input;
        const rest = { kind, title, issuer, country, number, score };
        const created = await tx.credential.create({
          data: {
            ...rest,
            tutorId: actor.id,
            issuedOn: day(issuedOn),
            expiresOn: day(expiresOn),
            fileId: file.id,
          },
        });
        await recordChange(exec(tx), {
          action: 'credential.add',
          entityType: 'Credential',
          entityId: created.id,
          after: { ...created, fileSha256: file.sha256 },
          personal: PERSONAL,
        });
        return (await this.load(tx, actor.id))!;
      });
    } catch (err) {
      await this.files.remove(file.id);
      throw err;
    }
  }

  async removeCredential(actor: AuthUser, id: string): Promise<Full> {
    const profile = await this.prisma.$transaction(async (tx) => {
      await this.editable(tx, actor.id);
      const c = await tx.credential.findFirst({ where: { id, tutorId: actor.id } });
      if (!c) throw new NotFoundException('credential not found');
      await tx.credential.delete({ where: { id } });
      await recordChange(exec(tx), {
        action: 'credential.remove',
        entityType: 'Credential',
        entityId: id,
        before: c,
        personal: PERSONAL,
      });
      return { fileId: c.fileId };
    });
    if (profile.fileId) await this.files.remove(profile.fileId);
    return (await this.load(this.prisma, actor.id))!;
  }

  /** The file of a credential, for its owner, an Admin or Staff; 404 to anyone else. */
  async credentialFile(actor: AuthUser, tutorId: string, id: string) {
    if (!isCentreRole(actor.role) && actor.id !== tutorId)
      throw new NotFoundException('file not found');
    const c = await this.prisma.credential.findFirst({ where: { id, tutorId } });
    if (!c?.fileId) throw new NotFoundException('file not found');
    return this.files.content(c.fileId);
  }

  /** POST /tutors/me/submit: everything needed for a decision is there (BR-TU-03). */
  async submit(actor: AuthUser): Promise<Full> {
    await this.mine(actor);
    return this.prisma.$transaction(async (tx) => {
      const p = await this.editable(tx, actor.id);
      const missing: string[] = [];
      if (!p.kind) missing.push('kind');
      if (!p.displayName) missing.push('displayName');
      if (!p.school) missing.push('school');
      if (!p.phone) missing.push('phone');
      if (!p.provinceCode) missing.push('provinceCode');
      if (p.subjects.length === 0) missing.push('subjects');
      if (p.areas.length === 0) missing.push('areas');
      // A CV says who the Tutor is, not what they are qualified for: it does not count here.
      if (!p.credentials.some((c) => c.kind !== 'CV')) missing.push('credentials');
      // An applicant sends a CV (docs/11 §4); a Tutor already hired does not need one.
      if (!isHired(p) && !p.credentials.some((c) => c.kind === 'CV'))
        missing.push('a CV credential');
      if (p.kind === 'STUDENT' && !p.credentials.some((c) => c.kind === 'STUDENT_CARD'))
        missing.push('a STUDENT_CARD credential');
      if (p.kind === 'TEACHER' && !(p.reportedToPrincipal && p.noOwnPupils))
        missing.push('reportedToPrincipal and noOwnPupils (BR-TU-03)');
      if (missing.length) {
        throw new UnprocessableEntityException({ message: 'the profile is not complete', missing });
      }
      const pending =
        p.credentials.some((c) => c.status === 'PENDING') ||
        p.subjects.some((s) => s.status === 'PENDING');
      if (p.status === 'VERIFIED') {
        // Already verified: only the new items need a look; the profile stays visible.
        if (!pending) throw new ConflictException('nothing new to review');
        await tx.tutorProfile.update({
          where: { tutorId: actor.id },
          data: { submittedAt: new Date() },
        });
      } else {
        await tx.tutorProfile.update({
          where: { tutorId: actor.id },
          data: { status: 'SUBMITTED', submittedAt: new Date() },
        });
        await this.statusChanged(tx, actor.id, p.status, 'SUBMITTED');
      }
      if (!p.recruitment && !isHired(p)) {
        // The first submit is the application: the CV round starts (docs/11 §4).
        await tx.recruitment.create({ data: { tutorId: actor.id } });
        await this.recruitmentChanged(tx, actor.id);
      }
      await recordChange(exec(tx), {
        action: 'tutor-profile.submit',
        entityType: 'TutorProfile',
        entityId: actor.id,
        before: { status: p.status },
        after: { status: p.status === 'VERIFIED' ? 'VERIFIED' : 'SUBMITTED' },
      });
      return (await this.load(tx, actor.id))!;
    });
  }

  // ---------------------------------------------------------------- Admin

  /**
   * GET /tutors/dashboard (Admin, Staff; docs/08 P7): how many profiles wait for a review, the
   * oldest of them, and how many Tutors are VERIFIED (the pool Staff match from).
   */
  async dashboard() {
    const [waitingReview, verified, oldest] = await Promise.all([
      this.prisma.tutorProfile.count({ where: WAITING }),
      this.prisma.tutorProfile.count({ where: { status: 'VERIFIED' } }),
      this.prisma.tutorProfile.findMany({
        where: WAITING,
        orderBy: [{ submittedAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
        take: 5,
      }),
    ]);
    return {
      waitingReview,
      verified,
      waiting: oldest.map((r) => ({
        tutorId: r.tutorId,
        displayName: r.displayName,
        status: r.status,
        submittedAt: r.submittedAt?.toISOString() ?? null,
      })),
    };
  }

  async list(q: {
    status?: ProfileStatus;
    stage?: RecruitmentStage;
    waiting?: 'true' | 'false';
    q?: string;
    orIds?: string[];
  }) {
    const search = q.q?.trim();
    const digits = search?.replace(/\D/g, '') ?? '';
    const provinces = search ? provinceCodesMatching(search) : [];
    const rows = await this.prisma.tutorProfile.findMany({
      where: {
        ...(q.status && { status: q.status }),
        ...(q.stage && { recruitment: { stage: q.stage } }),
        ...(q.waiting === 'true' && WAITING),
        ...(search && {
          OR: [
            { displayName: { contains: search, mode: 'insensitive' } },
            ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
            // A code: "GS.C.26123", "26123" or "2612" all find GS.C.26123 (docs/11 §2).
            ...(digits.length >= 3 && digits.length <= 5
              ? [{ codeNumber: { contains: digits } }]
              : []),
            ...(provinces.length ? [{ provinceCode: { in: provinces } }] : []),
            ...(q.orIds?.length ? [{ tutorId: { in: q.orIds } }] : []),
          ],
        }),
      },
      include: {
        recruitment: { select: { stage: true } },
        _count: {
          select: {
            credentials: { where: { status: 'PENDING' } },
            subjects: { where: { status: 'PENDING' } },
          },
        },
      },
      orderBy: [{ submittedAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      take: 200,
    });
    return rows.map((r) => ({
      tutorId: r.tutorId,
      displayName: r.displayName,
      code: codeOf(r),
      rank: r.rank,
      phone: r.phone,
      provinceCode: r.provinceCode,
      kind: r.kind,
      status: r.status,
      recruitmentStage: r.recruitment?.stage ?? null,
      submittedAt: r.submittedAt?.toISOString() ?? null,
      pendingCredentials: r._count.credentials,
      pendingSubjects: r._count.subjects,
    }));
  }

  async get(tutorId: string): Promise<Full> {
    const p = await this.load(this.prisma, tutorId);
    if (!p) throw new NotFoundException('tutor profile not found');
    return p;
  }

  /** POST /tutors/{id}/review: item decisions, then the decision on the profile. */
  async review(actor: AuthUser, tutorId: string, input: ReviewInput): Promise<Full> {
    if (actor.id === tutorId) throw new ForbiddenException('nobody reviews their own profile');
    const needsReason = ['NEEDS_CHANGES', 'REJECT', 'SUSPEND'].includes(input.decision);
    if (needsReason && !input.reason) {
      throw new UnprocessableEntityException('give the Tutor a reason for this decision');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'SELECT 1 FROM tutor_profiles WHERE tutor_id = $1::uuid FOR UPDATE',
        tutorId,
      );
      const p = await this.load(tx, tutorId);
      if (!p) throw new NotFoundException('tutor profile not found');
      // Hiring or rejecting an applicant ends their recruitment (docs/11 §4): the Admin's call.
      const recruits = !isHired(p) && (input.decision === 'VERIFY' || input.decision === 'REJECT');
      if (recruits && actor.role !== 'ADMIN') {
        throw new ForbiddenException('only an Admin hires or rejects an applicant');
      }
      if (recruits) {
        const refusal = p.recruitment
          ? recruitmentRefusal(p.recruitment, input.decision === 'VERIFY' ? 'HIRE' : 'REJECT')
          : 'the tutor has not applied';
        if (refusal) {
          throw new ConflictException({ message: refusal, code: 'RECRUITMENT_NOT_DONE' });
        }
      }
      const allowed: Record<string, ProfileStatus[]> = {
        VERIFY: ['SUBMITTED', 'VERIFIED'],
        NEEDS_CHANGES: ['SUBMITTED', 'VERIFIED'],
        REJECT: ['SUBMITTED'],
        SUSPEND: ['VERIFIED'],
        REINSTATE: ['SUSPENDED'],
      };
      if (!allowed[input.decision].includes(p.status)) {
        throw new ConflictException(`cannot ${input.decision} a ${p.status} profile`);
      }

      const owned = (ids: { id: string }[], list: { id: string }[], what: string) => {
        const known = new Set(list.map((x) => x.id));
        const stranger = ids.find((d) => !known.has(d.id));
        if (stranger)
          throw new UnprocessableEntityException(`${what} ${stranger.id} is not on this profile`);
      };
      owned(input.credentials, p.credentials, 'credential');
      owned(input.subjects, p.subjects, 'subject');
      for (const d of input.credentials) {
        await tx.credential.update({
          where: { id: d.id },
          data: { status: d.status, reviewNote: d.note },
        });
      }
      for (const d of input.subjects) {
        await tx.tutorSubject.update({
          where: { id: d.id },
          data: { status: d.status, reviewNote: d.note },
        });
      }
      const after = (await this.load(tx, tutorId))!;
      const today = todayInVietnam();

      if (input.decision === 'VERIFY') {
        const undecided = [
          ...after.credentials
            .filter((c) => c.status === 'PENDING')
            .map((c) => `credential ${c.title}`),
          ...after.subjects
            .filter((s) => s.status === 'PENDING')
            .map((s) => `subject ${s.subject}`),
        ];
        if (undecided.length) {
          throw new UnprocessableEntityException({
            message: 'decide every new item first',
            undecided,
          });
        }
        const valid = (c: (typeof after.credentials)[number]) =>
          c.kind !== 'CV' && credentialStatus(c, today) === 'VERIFIED';
        if (!after.credentials.some(valid)) {
          throw new UnprocessableEntityException('verify at least one valid credential');
        }
        if (!after.subjects.some((s) => s.status === 'VERIFIED')) {
          throw new UnprocessableEntityException('verify at least one subject');
        }
      }
      const next: ProfileStatus = {
        VERIFY: 'VERIFIED',
        NEEDS_CHANGES: 'NEEDS_CHANGES',
        REJECT: 'REJECTED',
        SUSPEND: 'SUSPENDED',
        REINSTATE: 'VERIFIED',
      }[input.decision] as ProfileStatus;

      await tx.tutorProfile.update({
        where: { tutorId },
        data: {
          status: next,
          ...(input.decision === 'VERIFY' && { verifiedAt: new Date(), submittedAt: null }),
        },
      });
      await tx.review.create({
        data: { tutorId, reviewerId: actor.id, decision: input.decision, reason: input.reason },
      });
      // VERIFY of an applicant who passed both rounds hires them (docs/11 §4): rank C and a code.
      if (input.decision === 'VERIFY' && !p.codeNumber) await this.hire(tx, tutorId, actor);
      if (recruits) {
        await tx.recruitment.update({
          where: { tutorId },
          data: {
            stage: input.decision === 'VERIFY' ? 'HIRED' : 'REJECTED',
            decidedAt: new Date(),
            decidedBy: actor.id,
          },
        });
        await this.recruitmentChanged(tx, tutorId, input.reason);
      }
      if (next !== p.status) await this.statusChanged(tx, tutorId, p.status, next);
      await recordChange(exec(tx), {
        action: 'tutor-profile.review',
        entityType: 'TutorProfile',
        entityId: tutorId,
        before: { status: p.status },
        after: {
          status: next,
          decision: input.decision,
          credentials: input.credentials.map(({ id, status }) => ({ id, status })),
          subjects: input.subjects.map(({ id, status }) => ({ id, status })),
        },
      });
      return (await this.load(tx, tutorId))!;
    });
  }

  /**
   * Rank C and a code GS.C.<YY><XXX> (docs/11 §2): YY = this year, XXX random among the free
   * numbers of that year. The UNIQUE index settles a race: the loser draws again.
   */
  private async hire(tx: Tx, tutorId: string, actor: AuthUser, now = new Date()) {
    const yy = yearDigits(now);
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
      const taken = await tx.tutorProfile.findMany({
        where: { codeNumber: { startsWith: yy } },
        select: { codeNumber: true },
      });
      const number = pickCodeNumber(yy, new Set(taken.map((t) => t.codeNumber!)));
      if (!number) {
        throw new ConflictException({
          message: `all 1000 tutor codes of 20${yy} are taken`,
          code: 'TUTOR_CODES_EXHAUSTED',
        });
      }
      // A savepoint, so that a duplicate number does not abort the review's transaction.
      await tx.$executeRawUnsafe('SAVEPOINT tutor_code');
      try {
        await tx.$executeRawUnsafe(
          `UPDATE tutor_profiles SET rank = 'C', code_number = $2, hired_at = $3::timestamptz,
                  rank_changed_at = $3::timestamptz WHERE tutor_id = $1::uuid`,
          tutorId,
          number,
          now.toISOString(),
        );
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT tutor_code');
      } catch (err) {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT tutor_code');
        if (/code_number|unique/i.test(String((err as Error).message))) continue;
        throw err;
      }
      const code = tutorCode('C', number);
      await tx.tutorCodeHistory.create({
        data: {
          tutorId,
          code,
          rank: 'C',
          change: 'HIRED',
          payFrom: currentPeriod(now),
          changedBy: actor.id,
        },
      });
      await this.publishContact(tx, tutorId);
      return code;
    }
    throw new ConflictException('could not draw a free tutor code; try again');
  }

  /** identity-service keeps the name, phone, province and code on the account. */
  private async publishContact(tx: Tx, tutorId: string) {
    const p = (await tx.tutorProfile.findUnique({ where: { tutorId } }))!;
    await enqueueEvent(exec(tx), 'TutorContactChanged', {
      tutorId,
      fullName: p.displayName,
      phone: p.phone,
      provinceCode: p.provinceCode,
      code: codeOf(p),
    });
  }

  /**
   * POST /tutors/{id}/rank-up (ADMIN): one rank up by hand (docs/11 §1). Only the code's prefix
   * changes; the new rank's pay applies from next month (TutorRankChanged, billing-service).
   */
  async rankUp(
    actor: AuthUser,
    tutorId: string,
    reason: string | undefined,
    now = new Date(),
    expectFrom?: TutorRank,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'SELECT 1 FROM tutor_profiles WHERE tutor_id = $1::uuid FOR UPDATE',
        tutorId,
      );
      const p = await this.load(tx, tutorId);
      if (!p) throw new NotFoundException('tutor profile not found');
      if (!p.rank || !p.codeNumber) {
        throw new ConflictException({ message: 'the tutor is not hired yet', code: 'NOT_HIRED' });
      }
      // The up-rank queue approved the rank it showed: someone raised it in between.
      if (expectFrom && p.rank !== expectFrom) {
        throw new ConflictException({
          message: 'the rank changed meanwhile',
          code: 'RANK_CHANGED',
        });
      }
      const to = nextRank(p.rank);
      if (!to) {
        throw new ConflictException({ message: 'already at the top rank', code: 'TOP_RANK' });
      }
      const code = tutorCode(to, p.codeNumber);
      const payFrom = nextPeriod(currentPeriod(now));
      await tx.tutorProfile.update({ where: { tutorId }, data: { rank: to, rankChangedAt: now } });
      await tx.tutorCodeHistory.create({
        data: { tutorId, code, rank: to, change: 'RANK_UP', payFrom, changedBy: actor.id, reason },
      });
      await enqueueEvent(exec(tx), 'TutorRankChanged', {
        tutorId,
        from: p.rank,
        to,
        code,
        effectiveFrom: payFrom,
      });
      await this.publishContact(tx, tutorId);
      await recordChange(exec(tx), {
        action: 'tutor.rank-up',
        entityType: 'TutorProfile',
        entityId: tutorId,
        before: { rank: p.rank, code: codeOf(p) },
        after: { rank: to, code, payFrom, reason: reason ?? null },
      });
      return (await this.load(tx, tutorId))!;
    });
  }

  // ---------------------------------------------------------------- Recruitment (docs/11 §4)

  /**
   * Locks an applicant's profile and checks `action` is allowed now: the profile is waiting for
   * the centre (SUBMITTED), not hired yet, and its recruitment is at the right stage.
   */
  private async applicant(tx: Tx, actor: AuthUser, tutorId: string, action: RecruitmentAction) {
    if (actor.id === tutorId) throw new ForbiddenException('nobody recruits themselves');
    await tx.$executeRawUnsafe(
      'SELECT 1 FROM tutor_profiles WHERE tutor_id = $1::uuid FOR UPDATE',
      tutorId,
    );
    const p = await this.load(tx, tutorId);
    if (!p) throw new NotFoundException('tutor profile not found');
    if (!p.recruitment || isHired(p)) {
      throw new ConflictException({ message: 'not an applicant', code: 'NOT_AN_APPLICANT' });
    }
    if (p.status !== 'SUBMITTED') {
      throw new ConflictException({
        message: `a ${p.status} profile is not being reviewed`,
        code: 'NOT_SUBMITTED',
      });
    }
    const refusal = recruitmentRefusal(p.recruitment, action);
    if (refusal) throw new ConflictException({ message: refusal, code: 'RECRUITMENT_STAGE' });
    return p as Full & { recruitment: Recruitment };
  }

  /** POST /tutors/{id}/recruitment/cv: the CV round is passed (docs/11 §4). */
  async passCv(actor: AuthUser, tutorId: string, note: string | null) {
    return this.prisma.$transaction(async (tx) => {
      const p = await this.applicant(tx, actor, tutorId, 'PASS_CV');
      if (!p.credentials.some((c) => c.kind === 'CV')) {
        throw new UnprocessableEntityException('the applicant sent no CV');
      }
      await tx.recruitment.update({
        where: { tutorId },
        data: {
          stage: recruitmentNext(p.recruitment.stage, 'PASS_CV'),
          cvPassedAt: new Date(),
          cvPassedBy: actor.id,
          cvNote: note,
        },
      });
      await this.recruitmentChanged(tx, tutorId);
      await recordChange(exec(tx), {
        action: 'recruitment.pass-cv',
        entityType: 'Recruitment',
        entityId: tutorId,
        before: { stage: p.recruitment.stage },
        after: { stage: 'CV_PASSED', note },
      });
      return (await this.load(tx, tutorId))!;
    });
  }

  /**
   * POST /tutors/{id}/recruitment/invite: one e-mail inviting to the interview AND the trial
   * teaching (identity-service sends it on TutorRecruitmentChanged). Sent again with new dates
   * until a result is recorded.
   */
  async invite(actor: AuthUser, tutorId: string, input: InviteInput, now = new Date()) {
    const interviewAt = new Date(input.interviewAt);
    const trialAt = new Date(input.trialAt);
    if (interviewAt <= now || trialAt <= now) {
      throw new UnprocessableEntityException('the interview and the trial must be in the future');
    }
    const place = input.place ?? (input.online ? null : centreAddress());
    if (!place) throw new UnprocessableEntityException('an online invitation needs its link');
    if (input.online && !/^https?:\/\/\S+$/.test(place)) {
      throw new UnprocessableEntityException('the online place must be a link (https://…)');
    }
    return this.prisma.$transaction(async (tx) => {
      const p = await this.applicant(tx, actor, tutorId, 'INVITE');
      const invitation = {
        interviewAt,
        trialAt,
        online: input.online,
        place,
        trialSubject: input.trialSubject,
        inviteNote: input.note,
      };
      await tx.recruitment.update({
        where: { tutorId },
        data: {
          ...invitation,
          stage: recruitmentNext(p.recruitment.stage, 'INVITE'),
          invitedAt: now,
          invitedBy: actor.id,
        },
      });
      await this.recruitmentChanged(tx, tutorId);
      await recordChange(exec(tx), {
        action: 'recruitment.invite',
        entityType: 'Recruitment',
        entityId: tutorId,
        before: { stage: p.recruitment.stage, interviewAt: p.recruitment.interviewAt },
        after: { stage: 'INVITED', ...invitation },
      });
      return (await this.load(tx, tutorId))!;
    });
  }

  /** POST /tutors/{id}/recruitment/results: Đạt / Không đạt of one round, with a note. */
  async recordResult(actor: AuthUser, tutorId: string, input: ResultInput, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const p = await this.applicant(tx, actor, tutorId, 'RECORD_RESULT');
      const data =
        input.round === 'INTERVIEW'
          ? { interviewResult: input.result, interviewNote: input.note, interviewRecordedAt: now }
          : { trialResult: input.result, trialNote: input.note, trialRecordedAt: now };
      await tx.recruitment.update({ where: { tutorId }, data });
      await recordChange(exec(tx), {
        action: 'recruitment.result',
        entityType: 'Recruitment',
        entityId: tutorId,
        before: {
          interviewResult: p.recruitment.interviewResult,
          trialResult: p.recruitment.trialResult,
        },
        after: { round: input.round, result: input.result, note: input.note },
      });
      return (await this.load(tx, tutorId))!;
    });
  }

  /** TutorRecruitmentChanged: identity-service e-mails the invitation, the hire, the rejection. */
  private async recruitmentChanged(tx: Tx, tutorId: string, reason: string | null = null) {
    const p = (await tx.tutorProfile.findUnique({
      where: { tutorId },
      include: { recruitment: true },
    }))!;
    const r = p.recruitment!;
    await enqueueEvent(exec(tx), 'TutorRecruitmentChanged', {
      tutorId,
      stage: r.stage,
      fullName: p.displayName,
      invitation:
        r.stage === 'INVITED'
          ? {
              interviewAt: r.interviewAt!.toISOString(),
              trialAt: r.trialAt!.toISOString(),
              online: r.online!,
              place: r.place!,
              trialSubject: r.trialSubject!,
              note: r.inviteNote,
            }
          : null,
      reason: r.stage === 'REJECTED' ? reason : null,
      code: r.stage === 'HIRED' ? codeOf(p) : null,
    });
  }

  private statusChanged(tx: Tx, tutorId: string, from: ProfileStatus, to: ProfileStatus) {
    return enqueueEvent(exec(tx), 'TutorStatusChanged', { tutorId, from, to });
  }
}
