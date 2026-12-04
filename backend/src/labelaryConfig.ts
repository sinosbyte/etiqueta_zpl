/**
 * The limits of the use of the Labelary service, read from the environment and CHECKED at start-up.
 *
 * A limit that is wrong must not be replaced by a default in silence, because the protection of the quota depends on it:
 * 0 or 0.5 would block everything, and 40000 would let the server pass what the service allows. So a variable that is
 * set and is not what it should be stops the application from starting, with a message that says which and why. A
 * variable that is not set takes its default.
 */

/** What the public service allows in a day (labelary.com/service.html, free plan). Without another plan, the limit of the server never goes above it. */
export const OFFICIAL_DAILY_LIMIT = 5_000;
/** The address of the public, free service. A paid plan and an own (on-premise) server have another host. */
export const PUBLIC_BASE_URL = 'https://api.labelary.com/v1/printers/8dpmm/labels';
/** The header that carries the key of a paid plan, unless LABELARY_API_KEY_HEADER says another. */
export const DEFAULT_API_KEY_HEADER = 'X-API-Key';
const MAX_PLAN_DAILY_LIMIT = 10_000_000;
/** The default on the free plan: 80% of the official limit. */
export const DEFAULT_DAILY_LIMIT = 4_000;
/**
 * The most room that may be held at once for mass exports, all users together (30% of the default limit). It is FIXED:
 * no environment variable changes it (there is none), so nothing in the configuration can raise it. The room really
 * held is the smaller of this and the daily limit (see readLabelaryLimits).
 */
export const MAX_GLOBAL_HOLD_SLOTS = 1_200;
/** Room one user may hold (a PDF of up to 501 labels and the tries that may have to be repeated). */
export const HOLD_MAX_PER_USER = 600;

export interface LabelaryLimits {
  dailyLimit: number;       // requests in any window of 24 hours, all users together
  lowThreshold: number;     // at or below this many left the state is 'low'
  holdLimit: number;        // requests that may be held at once for exports, all users together
  holdMaxPerUser: number;   // requests one user may hold
}

/** A whole number from the environment; undefined when the variable is not set; an Error when it is set and wrong. */
function readInteger(env: NodeJS.ProcessEnv, name: string, min: number, max: number): number | undefined {
  const raw = env[name];
  if (raw === undefined) return undefined;
  const text = raw.trim();
  const n = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, and it is ${JSON.stringify(raw)}`);
  }
  return n;
}

export interface LabelaryService {
  baseUrl: string;
  planDailyLimit: number;                // what the plan in use allows in a day
  headers: Record<string, string>;       // the key of a paid plan; empty without one
}

// An empty variable is "not set" here: that is what a compose file passes for a variable nobody filled in
const filled = (env: NodeJS.ProcessEnv, name: string): string | undefined => env[name]?.trim() || undefined;

/**
 * Which service is used: the public free one, a paid plan (its own host and a key) or an own server. What is set and
 * does not fit stops the start-up. The messages never show the key.
 */
export function readLabelaryService(env: NodeJS.ProcessEnv = process.env): LabelaryService {
  const baseUrl = filled(env, 'LABELARY_BASE_URL') ?? PUBLIC_BASE_URL;
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error(`LABELARY_BASE_URL must be an address, and it is ${JSON.stringify(baseUrl)}`);
  }
  const isPublic = url.hostname.toLowerCase() === new URL(PUBLIC_BASE_URL).hostname;

  const planDailyLimit = filled(env, 'LABELARY_PLAN_DAILY_LIMIT') === undefined
    ? OFFICIAL_DAILY_LIMIT
    : readInteger(env, 'LABELARY_PLAN_DAILY_LIMIT', 1, MAX_PLAN_DAILY_LIMIT)!;
  if (isPublic && planDailyLimit > OFFICIAL_DAILY_LIMIT) {
    throw new Error(`LABELARY_PLAN_DAILY_LIMIT above ${OFFICIAL_DAILY_LIMIT} needs LABELARY_BASE_URL with the host of the paid plan or of an own server`);
  }

  const key = filled(env, 'LABELARY_API_KEY');
  if (key === undefined) return { baseUrl, planDailyLimit, headers: {} };
  if (isPublic || url.protocol !== 'https:') {
    throw new Error('LABELARY_API_KEY needs LABELARY_BASE_URL with the HTTPS host of the paid plan');
  }
  if (!/^[\x21-\x7e]+$/.test(key)) throw new Error('LABELARY_API_KEY has spaces or characters a header cannot carry');
  const name = filled(env, 'LABELARY_API_KEY_HEADER') ?? DEFAULT_API_KEY_HEADER;
  if (!/^[A-Za-z0-9-]+$/.test(name)) throw new Error(`LABELARY_API_KEY_HEADER must be the name of a header, and it is ${JSON.stringify(name)}`);
  return { baseUrl, planDailyLimit, headers: { [name]: key } };
}

export function readLabelaryLimits(env: NodeJS.ProcessEnv = process.env): LabelaryLimits {
  const { planDailyLimit } = readLabelaryService(env);
  // 80% of what the plan allows: the rest covers what the service does not document (see config.ts)
  const dailyLimit = readInteger(env, 'LABELARY_DAILY_LIMIT', 1, planDailyLimit) ?? Math.max(1, Math.floor(planDailyLimit * 0.8));
  const lowThreshold = readInteger(env, 'LABELARY_LOW_THRESHOLD', 0, dailyLimit)
    ?? Math.min(dailyLimit, Math.max(1, Math.ceil(dailyLimit * 0.1)));
  // Not read from the environment: min(1,200, daily limit), and one user never more than 600 of it
  const holdLimit = Math.min(MAX_GLOBAL_HOLD_SLOTS, dailyLimit);
  return { dailyLimit, lowThreshold, holdLimit, holdMaxPerUser: Math.min(HOLD_MAX_PER_USER, holdLimit) };
}
