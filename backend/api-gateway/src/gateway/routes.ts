/**
 * Where each public API path goes (docs/02-cac-service.md §2). Paths are matched
 * after the `/api` prefix is removed; the downstream service receives the same path.
 */
export type ServiceKey =
  'identity' | 'student' | 'class' | 'schedule' | 'billing' | 'audit' | 'tutor' | 'academic';

export type Access =
  /** No token at all (invitation accept, iCal feed, payment link: each has its own). */
  | 'public'
  /** A valid ID token without a role yet (Tutor self-signup); the token is forwarded. */
  | 'token-only'
  /** A valid ID token with `userId` + `role` claims (everything else). */
  | 'role'
  /**
   * Public search (docs/10): a visitor without any token is forwarded as a guest (no X-User-*,
   * rate-limited per IP more tightly); a caller with a token is authenticated as for `role`.
   */
  | 'guest';

export type Resolution =
  | { kind: 'service'; service: ServiceKey; access: Access }
  | { kind: 'not-implemented' }
  | { kind: 'not-found' };

/** Specific paths that belong to another service than their first segment suggests. */
const EXCEPTIONS: { method?: string; pattern: RegExp; service: ServiceKey; access: Access }[] = [
  {
    method: 'POST',
    pattern: /^\/auth\/invitations\/[^/]+\/accept$/,
    service: 'identity',
    access: 'token-only',
  },
  { method: 'POST', pattern: /^\/auth\/register$/, service: 'identity', access: 'token-only' },
  // Public search (docs/10): the catalog, the Tutor directory and the listed price list.
  { method: 'GET', pattern: /^\/classes\/catalog$/, service: 'class', access: 'guest' },
  { method: 'GET', pattern: /^\/price-list$/, service: 'class', access: 'guest' },
  { method: 'GET', pattern: /^\/tutors\/directory(\/[^/]+)?$/, service: 'tutor', access: 'guest' },
  // The province / ward lists of the public search's location filter (public reference data).
  {
    method: 'GET',
    pattern: /^\/tutors\/locations\/provinces(\/\d+\/wards)?$/,
    service: 'tutor',
    access: 'guest',
  },
  { pattern: /^\/students\/[^/]+\/classes$/, service: 'class', access: 'role' },
  { pattern: /^\/students\/[^/]+\/attendance$/, service: 'schedule', access: 'role' },
  { method: 'GET', pattern: /^\/calendar\/[^/]+\.ics$/, service: 'schedule', access: 'public' },
  // Payroll (docs/07 §6): the provider signs its notice; the sandbox link carries its own token.
  {
    method: 'POST',
    pattern: /^\/billing\/payroll\/webhook$/,
    service: 'billing',
    access: 'public',
  },
  {
    method: 'GET',
    pattern: /^\/billing\/sandbox\/payments\/[^/]+$/,
    service: 'billing',
    access: 'public',
  },
  {
    method: 'POST',
    pattern: /^\/billing\/sandbox\/payments\/[^/]+$/,
    service: 'billing',
    access: 'public',
  },
];

const BY_PREFIX: Record<string, ServiceKey | 'not-implemented'> = {
  auth: 'identity',
  users: 'identity',
  students: 'student',
  parents: 'student',
  family: 'student', // family link codes (docs/08 §3.1)
  classes: 'class', // includes the catalog, /classes/catalog (docs/08 §4.1)
  'price-list': 'class', // the centre's listed price list (docs/10)
  favourites: 'class', // a family's favourite Classes and Tutors (docs/08 §4.1)
  proposals: 'class', // "Gửi đề xuất cho phụ huynh" (docs/08 §4.1)
  'learning-requests': 'class', // docs/08 §4.2
  schedules: 'schedule',
  sessions: 'schedule',
  // Leave requests, the family's confirmation of a Session, ratings of Tutors (docs/08 §5.2).
  'leave-requests': 'schedule',
  'session-confirmations': 'schedule',
  'tutor-ratings': 'schedule',
  billing: 'billing',
  audit: 'audit', // Admin-only audit trail (ADR-0005)
  tutors: 'tutor', // Tutor profiles, their verification, the public directory (docs/07 §2, docs/08 §4.1)
  academic: 'academic', // the online classroom: notes, materials, assignments, progress (docs/08 §5.1)
  // Out of MVP scope (BR-SYS-03).
  notifications: 'not-implemented',
  webhooks: 'not-implemented',
};

export function resolveRoute(method: string, path: string): Resolution {
  // Service-to-service endpoints are never reachable through the gateway.
  if (/(^|\/)internal(\/|$)/.test(path)) return { kind: 'not-found' };

  for (const route of EXCEPTIONS) {
    if ((!route.method || route.method === method) && route.pattern.test(path)) {
      return { kind: 'service', service: route.service, access: route.access };
    }
  }
  const target = BY_PREFIX[path.split('/')[1] ?? ''];
  if (!target) return { kind: 'not-found' };
  if (target === 'not-implemented') return { kind: 'not-implemented' };
  return { kind: 'service', service: target, access: 'role' };
}

export function serviceUrls(env: NodeJS.ProcessEnv = process.env): Record<ServiceKey, string> {
  return {
    identity: env.IDENTITY_SERVICE_URL ?? 'http://identity-service:3001',
    student: env.STUDENT_SERVICE_URL ?? 'http://student-service:3002',
    class: env.CLASS_SERVICE_URL ?? 'http://class-service:3003',
    schedule: env.SCHEDULE_SERVICE_URL ?? 'http://schedule-service:3004',
    billing: env.BILLING_SERVICE_URL ?? 'http://billing-service:3006',
    audit: env.AUDIT_SERVICE_URL ?? 'http://audit-service:3008',
    tutor: env.TUTOR_SERVICE_URL ?? 'http://tutor-service:3009',
    academic: env.ACADEMIC_SERVICE_URL ?? 'http://academic-service:3005',
  };
}

/** Most distinct route labels the gateway reports; further ones become `OTHER`. */
const MAX_ROUTE_LABELS = 300;
const seenRouteLabels = new Set<string>();

/** A path segment that names a resource (`invoices`, `open-invoices`, `me`), not an id. */
const STATIC_SEGMENT = /^[a-z][a-z-]{0,39}$/;

/**
 * The route template a request is reported under in metrics, e.g.
 * `/billing/invoices/3f…/qr` → `/billing/invoices/:id/qr`. Ids, tokens and anything that
 * is not a plain word become `:id`, so a label never carries user data and the number of
 * series stays bounded even when clients send arbitrary paths.
 */
export function routeLabel(path: string, resolution: Resolution): string {
  if (resolution.kind === 'not-found') return 'UNMATCHED';
  const segments = path.split('/').filter(Boolean);
  if (resolution.kind === 'not-implemented') return `/${segments[0]}/**`;
  const label =
    '/' +
    segments
      .map((s) => (s.endsWith('.ics') ? ':token.ics' : STATIC_SEGMENT.test(s) ? s : ':id'))
      .join('/');
  if (seenRouteLabels.has(label)) return label;
  if (seenRouteLabels.size >= MAX_ROUTE_LABELS) return 'OTHER';
  seenRouteLabels.add(label);
  return label;
}
