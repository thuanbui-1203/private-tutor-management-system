import {
  createEvent,
  EVENT_CATALOG,
  EVENT_TYPES,
  parseEvent,
  routingKeyOf,
  safeParseEvent,
  type EventType,
} from '../src';
import { ids, invalidData, validData } from './fixtures';

const meta = { correlationId: ids.correlation, occurredAt: new Date('2026-11-18T09:00:00Z') };

describe.each(EVENT_TYPES)('%s', (eventType: EventType) => {
  it('round-trips a valid payload through JSON', () => {
    const event = createEvent(eventType, validData[eventType] as never, meta);
    const received = parseEvent(JSON.parse(JSON.stringify(event)));

    expect(received).toEqual(event);
    expect(received.eventType).toBe(eventType);
    expect(received.version).toBe(1);
    expect(received.correlationId).toBe(ids.correlation);
    expect(received.occurredAt).toBe('2026-11-18T09:00:00.000Z');
  });

  it(`rejects an invalid payload: ${invalidData[eventType].reason}`, () => {
    const raw = {
      eventId: ids.user,
      eventType,
      occurredAt: '2026-11-18T09:00:00Z',
      correlationId: ids.correlation,
      version: 1,
      data: invalidData[eventType].data,
    };
    expect(() => parseEvent(raw)).toThrow();
    expect(safeParseEvent(raw).success).toBe(false);
  });
});

describe('UserRegistered: the sign-up profile (docs/08 P2)', () => {
  const raw = (data: Record<string, unknown>) => ({
    eventId: ids.user,
    eventType: 'UserRegistered',
    occurredAt: '2026-11-18T09:00:00Z',
    correlationId: ids.correlation,
    version: 1,
    data: { ...validData.UserRegistered, ...data },
  });

  it.each([
    ['unknown role', { role: 'OWNER' }],
    ['dob with a time', { dob: '2010-04-12T00:00:00Z' }],
    ['dob in day/month/year', { dob: '12/04/2010' }],
    ['dob not a date at all', { dob: 'yesterday' }],
    ['blank fullName', { fullName: '   ' }],
    ['fullName over 100 characters', { fullName: 'A'.repeat(101) }],
    ['fullName not a string', { fullName: 42 }],
  ])('rejects %s', (_reason, data) => {
    expect(safeParseEvent(raw(data)).success).toBe(false);
  });

  it('accepts a sign-up without fullName and dob (they are optional)', () => {
    expect(safeParseEvent(raw({ fullName: undefined, dob: undefined })).success).toBe(true);
  });
});

describe('envelope', () => {
  const valid = createEvent('ClassClosed', { classId: ids.class }, meta);

  it.each([
    ['unknown eventType', { ...valid, eventType: 'ClassDeleted' }],
    ['unsupported version', { ...valid, version: 2 }],
    ['eventId is not a UUID', { ...valid, eventId: 'evt-1' }],
    ['occurredAt has no timezone', { ...valid, occurredAt: '2026-11-18T09:00:00' }],
    ['missing correlationId', { ...valid, correlationId: undefined }],
  ])('rejects %s', (_reason, raw) => {
    expect(safeParseEvent(raw).success).toBe(false);
  });

  it('generates a UUID eventId when none is given', () => {
    expect(valid.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(createEvent('ClassClosed', { classId: ids.class }, meta).eventId).not.toBe(
      valid.eventId,
    );
  });

  it('refuses to create an event whose payload breaks the contract', () => {
    expect(() =>
      createEvent('StudentEnrolled', { ...validData.StudentEnrolled, status: 'ACTIVE' }, meta),
    ).toThrow(/AWAITING_PAYMENT/);
  });
});

describe('cross-field rules', () => {
  it('accepts a Per-session enrollment that starts ACTIVE', () => {
    const data = {
      ...validData.StudentEnrolled,
      feeType: 'PER_SESSION',
      status: 'ACTIVE',
    } as const;
    expect(() => createEvent('StudentEnrolled', data, meta)).not.toThrow();
  });

  it('accepts a free TRIAL class; a trialPay of an older event is dropped (docs/11 §1)', () => {
    const data = {
      ...validData.ClassCreated,
      kind: 'TRIAL',
      feeAmount: 0,
      chargeAbsent: false,
      trialPay: { amount: 180000, setBy: ids.user },
    } as const;
    expect(createEvent('ClassCreated', data, meta).data).not.toHaveProperty('trialPay');
  });

  it('rejects a TRIAL class with a fee', () => {
    const trial = { ...validData.ClassCreated, kind: 'TRIAL' } as const;
    expect(() => createEvent('ClassCreated', trial, meta)).toThrow(/TRIAL class is free/);
  });

  it('a rank only goes up; codes keep their shape (docs/11 §2)', () => {
    const down = { ...validData.TutorRankChanged, from: 'TC', to: 'C' } as const;
    expect(() => createEvent('TutorRankChanged', down, meta)).toThrow(/only goes up/);
    const contact = { ...validData.TutorContactChanged, code: 'GS.TC.26001' };
    expect(() => createEvent('TutorContactChanged', contact, meta)).not.toThrow();
    const student = {
      ...validData.FamilyContactChanged,
      role: 'STUDENT',
      code: 'HS.26001',
    } as const;
    expect(() => createEvent('FamilyContactChanged', student, meta)).not.toThrow();
  });

  it('still reads a ClassCreated published before P4 (no kind)', () => {
    const data = { ...validData.ClassCreated, kind: undefined };
    expect(() => createEvent('ClassCreated', data, meta)).not.toThrow();
  });

  it('rejects enrollmentId on a MONTHLY invoice', () => {
    const data = { ...validData.InvoiceIssued, kind: 'MONTHLY' } as const;
    expect(() => createEvent('InvoiceIssued', data, meta)).toThrow(/enrollmentId/);
  });

  it('requires enrollmentId when an Enrollment invoice is paid', () => {
    const data = { ...validData.PaymentReceived, invoiceKind: 'ENROLLMENT' } as const;
    expect(() => createEvent('PaymentReceived', data, meta)).toThrow(/enrollmentId/);
    expect(() =>
      createEvent('PaymentReceived', { ...data, enrollmentId: ids.enrollment }, meta),
    ).not.toThrow();
  });
});

describe('routing keys', () => {
  it('are unique and follow <aggregate>.<action>', () => {
    const keys = EVENT_TYPES.map(routingKeyOf);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z]+\.[a-z]+(-[a-z]+)*$/);
  });

  it('never route an event back to its own producer', () => {
    for (const type of EVENT_TYPES) {
      const def = EVENT_CATALOG[type];
      expect(def.consumers).not.toContain(def.producer);
    }
  });
});
