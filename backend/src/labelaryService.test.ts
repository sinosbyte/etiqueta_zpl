import { DEFAULT_API_KEY_HEADER, PUBLIC_BASE_URL, readLabelaryLimits, readLabelaryService } from './labelaryConfig';

/**
 * Which rendering service is used (free, paid plan or own server). A setting that does not fit stops the start-up:
 * a key sent to the wrong place, or a limit the plan does not give, must not pass in silence.
 */

const service = (env: Record<string, string>) => readLabelaryService(env as NodeJS.ProcessEnv);
const limits = (env: Record<string, string>) => readLabelaryLimits(env as NodeJS.ProcessEnv);

const PAID = 'https://plan.example.test/v1/printers/8dpmm/labels';
const OWN = 'http://render.internal:8080/v1/printers/8dpmm/labels';
const KEY = 'test-key-123';

describe('the free public service', () => {
  test('is what is used with nothing set, and with the empty variables a compose file passes', () => {
    const empty = { LABELARY_BASE_URL: '', LABELARY_PLAN_DAILY_LIMIT: '', LABELARY_API_KEY: '', LABELARY_API_KEY_HEADER: ' ' };
    for (const env of [{}, empty]) {
      expect(service(env)).toEqual({ baseUrl: PUBLIC_BASE_URL, planDailyLimit: 5_000, headers: {} });
      expect(limits(env).dailyLimit).toBe(4_000);
    }
  });

  test('cannot be given a limit above its own, or a key', () => {
    expect(() => service({ LABELARY_PLAN_DAILY_LIMIT: '20000' })).toThrow(/needs LABELARY_BASE_URL/);
    expect(() => service({ LABELARY_API_KEY: KEY })).toThrow(/needs LABELARY_BASE_URL/);
    expect(() => service({ LABELARY_BASE_URL: PUBLIC_BASE_URL, LABELARY_API_KEY: KEY })).toThrow(/needs LABELARY_BASE_URL/);
  });
});

describe('a paid plan', () => {
  const env = { LABELARY_BASE_URL: PAID, LABELARY_PLAN_DAILY_LIMIT: '20000', LABELARY_API_KEY: KEY };

  test('sends the key in its header and uses 80% of the plan', () => {
    expect(service(env).headers).toEqual({ [DEFAULT_API_KEY_HEADER]: KEY });
    expect(limits(env)).toEqual({ dailyLimit: 16_000, lowThreshold: 1_600, holdLimit: 1_200, holdMaxPerUser: 600 });
  });

  test('takes another header name, and a daily limit up to the plan', () => {
    expect(service({ ...env, LABELARY_API_KEY_HEADER: 'Authorization-Key' }).headers).toEqual({ 'Authorization-Key': KEY });
    expect(limits({ ...env, LABELARY_DAILY_LIMIT: '20000' }).dailyLimit).toBe(20_000);
    expect(() => limits({ ...env, LABELARY_DAILY_LIMIT: '20001' })).toThrow(/from 1 to 20000/);
  });

  test('never sends the key by plain HTTP, and no message shows it', () => {
    for (const bad of [{ ...env, LABELARY_BASE_URL: OWN }, { ...env, LABELARY_API_KEY: 'two words' }, { ...env, LABELARY_API_KEY_HEADER: 'a: b' }]) {
      let message = '';
      try { service(bad); } catch (e) { message = (e as Error).message; }
      expect(message).not.toBe('');
      expect(message).not.toContain(bad.LABELARY_API_KEY);
    }
  });
});

describe('an own server', () => {
  test('may be plain HTTP inside the network, without a key, with its own limit', () => {
    const env = { LABELARY_BASE_URL: OWN, LABELARY_PLAN_DAILY_LIMIT: '100000' };
    expect(service(env).headers).toEqual({});
    expect(limits(env).dailyLimit).toBe(80_000);
  });

  test.each([['abc'], ['0'], ['1.5'], ['20,000']])('a plan limit of %j stops the start-up', value => {
    expect(() => service({ LABELARY_BASE_URL: OWN, LABELARY_PLAN_DAILY_LIMIT: value })).toThrow(/LABELARY_PLAN_DAILY_LIMIT/);
  });

  test('an address that is not one stops the start-up', () => {
    expect(() => service({ LABELARY_BASE_URL: 'render.internal' })).toThrow(/LABELARY_BASE_URL/);
  });
});
