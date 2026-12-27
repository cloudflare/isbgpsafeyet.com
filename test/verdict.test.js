const { classify, parseMock, isWARP } = require('../src/js/verdict.js');

describe('classify', function() {
  test('both checks pass is a success', () => {
    expect(classify({ rov: 'pass', aspa: 'pass' })).toBe('success');
  })

  test('both checks fail is a failure', () => {
    expect(classify({ rov: 'fail', aspa: 'fail' })).toBe('failure');
  })

  test('one check passing is partial', () => {
    expect(classify({ rov: 'pass', aspa: 'fail' })).toBe('partial');
    expect(classify({ rov: 'fail', aspa: 'pass' })).toBe('partial');
  })
})

describe('parseMock', function() {
  test('returns null without a mock parameter', () => {
    expect(parseMock('')).toBeNull();
    expect(parseMock('?other=1')).toBeNull();
  })

  test('parses both checks', () => {
    expect(parseMock('?mock=rov:pass,aspa:fail')).toEqual({ rov: 'pass', aspa: 'fail' });
  })

  test('parses a single check', () => {
    expect(parseMock('?mock=aspa:pass')).toEqual({ aspa: 'pass' });
  })

  test('parses warp and error', () => {
    expect(parseMock('?mock=warp')).toEqual({ warp: true });
    expect(parseMock('?mock=error')).toEqual({ error: true });
  })

  test('ignores unknown checks and outcomes', () => {
    expect(parseMock('?mock=bgpsec:pass')).toBeNull();
    expect(parseMock('?mock=rov:maybe')).toBeNull();
    expect(parseMock('?mock=rov:pass,nonsense')).toEqual({ rov: 'pass' });
  })
})

describe('isWARP', function() {
  test('detects WARP from a trace response', () => {
    expect(isWARP('colo=ORD\nwarp=on\ngateway=off')).toBe(true);
    expect(isWARP('colo=ORD\nwarp=plus\ngateway=off')).toBe(true);
  })

  test('is false when WARP is off', () => {
    expect(isWARP('colo=ORD\nwarp=off\ngateway=off')).toBe(false);
  })

  test('is false for a response that is not a trace', () => {
    expect(isWARP('<html>Not found</html>')).toBe(false);
    expect(isWARP('')).toBe(false);
    expect(isWARP(undefined)).toBe(false);
  })
})
