import { accessDay, accessStatus, allowedWhileExpired, isAccessExpired, isValidDay, _setAccessClock } from './companyAccess';

/** The rule of the access validity (companyAccess.ts) with a fixed clock. The server runs in UTC. */

const at = (iso: string) => new Date(iso);
afterEach(() => _setAccessClock());

describe('the day it is in America/Sao_Paulo, from an instant in UTC', () => {
  test('midnight of São Paulo is 03:00 UTC: until then it is still the day before', () => {
    expect(accessDay(at('2026-12-11T00:00:00Z'))).toBe('2026-12-10');     // 21:00 of the 10th
    expect(accessDay(at('2026-12-11T02:59:59.999Z'))).toBe('2026-12-10'); // 23:59:59 of the 10th
    expect(accessDay(at('2026-12-11T03:00:00Z'))).toBe('2026-12-11');     // 00:00 of the 11th
  });
  test('turn of the month and of the year', () => {
    expect(accessDay(at('2027-01-01T02:59:59Z'))).toBe('2026-12-31');
    expect(accessDay(at('2027-01-01T03:00:00Z'))).toBe('2027-01-01');
    expect(accessDay(at('2028-03-01T02:59:59Z'))).toBe('2028-02-29');
  });
  test('does not depend on the time zone of the machine', () => {
    const before = process.env.TZ;
    try {
      for (const tz of ['UTC', 'Asia/Tokyo', 'Pacific/Honolulu']) {
        process.env.TZ = tz;
        expect(accessDay(at('2026-12-11T02:59:59Z'))).toBe('2026-12-10');
      }
    } finally {
      if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
    }
  });
});

describe('the status of a company', () => {
  test('no date: never blocked', () => {
    expect(accessStatus(null, at('2099-01-01T12:00:00Z'))).toBe('none');
    expect(isAccessExpired({ accessExpiresOn: null }, at('2099-01-01T12:00:00Z'))).toBe(false);
  });
  test('a future date: active', () => {
    expect(accessStatus('2027-01-01', at('2026-12-04T12:00:00Z'))).toBe('active');
  });
  test('the last day is valid from beginning to end, and the next one is not', () => {
    expect(accessStatus('2026-12-10', at('2026-12-10T03:00:00Z'))).toBe('active');   // 00:00 of the 10th
    expect(accessStatus('2026-12-10', at('2026-12-11T02:59:59.999Z'))).toBe('active');
    expect(accessStatus('2026-12-10', at('2026-12-11T03:00:00Z'))).toBe('expired');
  });
  test('moving the date forward or removing it gives the access back', () => {
    _setAccessClock(() => at('2026-12-20T12:00:00Z'));
    expect(isAccessExpired({ accessExpiresOn: '2026-12-10' })).toBe(true);
    expect(isAccessExpired({ accessExpiresOn: '2027-12-10' })).toBe(false);
    expect(isAccessExpired({ accessExpiresOn: null })).toBe(false);
  });
  test('the platform company is never blocked', () => {
    expect(isAccessExpired({ companyIsPlatform: true, accessExpiresOn: '2000-01-01' })).toBe(false);
  });
});

describe('what a date may be', () => {
  test.each(['2026-12-10', '2028-02-29', '2000-01-01', '9999-12-31'])('%s is a day', v => expect(isValidDay(v)).toBe(true));
  test.each(['2026-02-29', '2026-13-01', '2026-00-10', '2026-12-32', '10/12/2026', '2026-12-10T00:00:00Z', '1999-12-31', '', 'abc'])(
    '%s is not', v => expect(isValidDay(v)).toBe(false));
});

describe('what an expired session may still call', () => {
  test('only who am I and the change of the own password', () => {
    expect(allowedWhileExpired('GET', '/api/me')).toBe(true);
    expect(allowedWhileExpired('GET', '/api/me/')).toBe(true);
    expect(allowedWhileExpired('POST', '/api/auth/change-password')).toBe(true);
  });
  test.each([
    ['PATCH', '/api/me'], ['HEAD', '/api/me'], ['DELETE', '/api/me'], ['POST', '/api/me'], ['GET', '/api/me/designs'],
    ['GET', '/api/meta'], ['GET', '/api/me%2F..%2Fdesigns'], ['GET', '/API/ME'], ['GET', '/api/auth/change-password'],
    ['POST', '/api/auth/change-password/x'], ['GET', '/api/designs'], ['GET', '/api/designs/api/me'], ['GET', '//api/me'],
  ])('%s %s is blocked', (method, path) => expect(allowedWhileExpired(method, path)).toBe(false));
});
