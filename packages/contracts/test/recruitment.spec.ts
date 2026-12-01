import { recruitmentNext, recruitmentRefusal, type RecruitmentState } from '../src';

const at = (
  stage: RecruitmentState['stage'],
  interviewResult: RecruitmentState['interviewResult'] = null,
  trialResult: RecruitmentState['trialResult'] = null,
): RecruitmentState => ({ stage, interviewResult, trialResult });

describe('recruitment state machine (docs/11 §4)', () => {
  it('goes APPLIED → CV_PASSED → INVITED → HIRED', () => {
    expect(recruitmentRefusal(at('APPLIED'), 'PASS_CV')).toBeNull();
    expect(recruitmentNext('APPLIED', 'PASS_CV')).toBe('CV_PASSED');
    expect(recruitmentRefusal(at('CV_PASSED'), 'INVITE')).toBeNull();
    expect(recruitmentNext('CV_PASSED', 'INVITE')).toBe('INVITED');
    expect(recruitmentRefusal(at('INVITED'), 'RECORD_RESULT')).toBeNull();
    expect(recruitmentNext('INVITED', 'RECORD_RESULT')).toBe('INVITED');
    expect(recruitmentRefusal(at('INVITED', 'PASSED', 'PASSED'), 'HIRE')).toBeNull();
    expect(recruitmentNext('INVITED', 'HIRE')).toBe('HIRED');
  });

  it('never skips a round', () => {
    expect(recruitmentRefusal(at('APPLIED'), 'INVITE')).toMatch(/CV round first/);
    expect(recruitmentRefusal(at('CV_PASSED'), 'RECORD_RESULT')).toMatch(/invite/);
    expect(recruitmentRefusal(at('CV_PASSED'), 'HIRE')).toMatch(/invite/);
    expect(recruitmentRefusal(at('CV_PASSED'), 'PASS_CV')).toMatch(/already decided/);
  });

  it('hires only when both rounds are passed', () => {
    expect(recruitmentRefusal(at('INVITED'), 'HIRE')).toMatch(/both/);
    expect(recruitmentRefusal(at('INVITED', 'PASSED'), 'HIRE')).toMatch(/both/);
    expect(recruitmentRefusal(at('INVITED', 'PASSED', 'FAILED'), 'HIRE')).toMatch(/both/);
  });

  it('a new invitation date only before any result', () => {
    expect(recruitmentRefusal(at('INVITED'), 'INVITE')).toBeNull();
    expect(recruitmentRefusal(at('INVITED', 'FAILED'), 'INVITE')).toMatch(/already recorded/);
  });

  it('rejects at any open stage, never twice or after the hire', () => {
    for (const s of ['APPLIED', 'CV_PASSED', 'INVITED'] as const)
      expect(recruitmentRefusal(at(s), 'REJECT')).toBeNull();
    expect(recruitmentRefusal(at('HIRED'), 'REJECT')).not.toBeNull();
    expect(recruitmentRefusal(at('REJECTED'), 'REJECT')).not.toBeNull();
    expect(recruitmentRefusal(at('REJECTED'), 'PASS_CV')).not.toBeNull();
  });
});
