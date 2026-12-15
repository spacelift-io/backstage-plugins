import { validateHostUrl } from './hostUrl';

describe('validateHostUrl', () => {
  it('accepts valid bare hostnames', () => {
    expect(validateHostUrl('myorg.app.spacelift.io')).toBe('myorg.app.spacelift.io');
    expect(validateHostUrl('  ishdril.app.spacelift.tf  ')).toBe('ishdril.app.spacelift.tf');
  });

  it.each([
    '',
    '   ',
    'https://myorg.app.spacelift.io',
    'myorg.app.spacelift.io/graphql',
    'user@myorg.app.spacelift.io',
    'myorg.app.spacelift.io:443',
    'localhost',
    '-bad.spacelift.io',
  ])('rejects invalid hostUrl "%s"', invalid => {
    expect(() => validateHostUrl(invalid)).toThrow(/Invalid spacelift\.hostUrl/);
  });
});
