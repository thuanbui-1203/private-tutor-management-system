import { z } from 'zod';

/**
 * Where a Tutor stands in recruitment (docs/11 §4): APPLIED (profile + CV sent) → CV_PASSED →
 * INVITED (one e-mail for the interview and the trial teaching) → HIRED or REJECTED. A Tutor
 * VERIFIED before recruitment existed counts as HIRED.
 */
export const RecruitmentStage = z.enum(['APPLIED', 'CV_PASSED', 'INVITED', 'HIRED', 'REJECTED']);
export type RecruitmentStage = z.infer<typeof RecruitmentStage>;

/** Đạt / Không đạt of the interview or the trial teaching. */
export const RoundResult = z.enum(['PASSED', 'FAILED']);
export type RoundResult = z.infer<typeof RoundResult>;

/** The two rounds after the invitation, recorded separately. */
export const RecruitmentRound = z.enum(['INTERVIEW', 'TRIAL']);
export type RecruitmentRound = z.infer<typeof RecruitmentRound>;

export const RECRUITMENT_STAGE_LABEL: Record<RecruitmentStage, string> = {
  APPLIED: 'Chờ duyệt CV',
  CV_PASSED: 'Đạt vòng CV',
  INVITED: 'Đã mời phỏng vấn và dạy thử',
  HIRED: 'Đã nhận',
  REJECTED: 'Không nhận',
};

export type RecruitmentAction = 'PASS_CV' | 'INVITE' | 'RECORD_RESULT' | 'HIRE' | 'REJECT';

export interface RecruitmentState {
  stage: RecruitmentStage;
  interviewResult: RoundResult | null;
  trialResult: RoundResult | null;
}

/**
 * Why `action` is not allowed now, or null when it is. The one place the recruitment's state
 * machine lives: tutor-service applies it, the admin page uses it to show the right buttons.
 */
export function recruitmentRefusal(s: RecruitmentState, action: RecruitmentAction): string | null {
  const recorded = s.interviewResult !== null || s.trialResult !== null;
  switch (action) {
    case 'PASS_CV':
      return s.stage === 'APPLIED' ? null : 'the CV round is already decided';
    case 'INVITE':
      if (s.stage === 'CV_PASSED') return null;
      if (s.stage === 'INVITED' && !recorded) return null; // a new date, before any result
      return s.stage === 'INVITED'
        ? 'a result is already recorded; the invitation cannot change'
        : 'pass the CV round first';
    case 'RECORD_RESULT':
      return s.stage === 'INVITED' ? null : 'invite the tutor to the interview first';
    case 'HIRE':
      if (s.stage !== 'INVITED') return 'invite the tutor to the interview first';
      return s.interviewResult === 'PASSED' && s.trialResult === 'PASSED'
        ? null
        : 'both the interview and the trial teaching must be passed';
    case 'REJECT':
      return s.stage === 'HIRED' || s.stage === 'REJECTED' ? `already ${s.stage}` : null;
  }
}

/** The stage after `action` (assumed allowed). */
export function recruitmentNext(stage: RecruitmentStage, action: RecruitmentAction) {
  const next: Record<RecruitmentAction, RecruitmentStage> = {
    PASS_CV: 'CV_PASSED',
    INVITE: 'INVITED',
    RECORD_RESULT: stage,
    HIRE: 'HIRED',
    REJECT: 'REJECTED',
  };
  return next[action];
}

/** The invitation to the interview and the trial teaching (docs/11 §4). */
export const RecruitmentInvitation = z.object({
  interviewAt: z.iso.datetime({ offset: true }),
  trialAt: z.iso.datetime({ offset: true }),
  /** Online: `place` is the meeting link; otherwise an address (default: the centre's). */
  online: z.boolean(),
  place: z.string().trim().min(1).max(300),
  trialSubject: z.string().trim().min(1).max(50),
  note: z.string().trim().max(1000).nullable(),
});
export type RecruitmentInvitation = z.infer<typeof RecruitmentInvitation>;
