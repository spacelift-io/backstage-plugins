import { createTokenCipher } from './tokenCipher';

const SECRET_A = 'test-encryption-secret-at-least-32-chars!';
const SECRET_B = 'another-encryption-secret-32-chars-long!!';

describe('createTokenCipher', () => {
  const cipher = createTokenCipher(SECRET_A);

  it('should decrypt what it encrypted', () => {
    const payload = cipher.encrypt('refresh-token-value');

    expect(payload).not.toContain('refresh-token-value');
    expect(cipher.decrypt(payload)).toEqual('refresh-token-value');
  });

  it('should use a fresh IV for every encryption', () => {
    expect(cipher.encrypt('same')).not.toEqual(cipher.encrypt('same'));
  });

  it('should fail to decrypt with a different secret', () => {
    const payload = cipher.encrypt('token');

    expect(() => createTokenCipher(SECRET_B).decrypt(payload)).toThrow();
  });

  it('should fail to decrypt a tampered payload', () => {
    const [version, iv, authTag, ciphertext] = cipher.encrypt('token').split('.');
    expect(version).toBe('v1');
    const tampered = Buffer.from(ciphertext, 'base64');
    tampered[0] ^= 0xff;

    expect(() =>
      cipher.decrypt([version, iv, authTag, tampered.toString('base64')].join('.'))
    ).toThrow();
  });

  it('should reject empty or short encryption keys', () => {
    expect(() => createTokenCipher('')).toThrow(
      'Token encryption key must be at least 32 characters'
    );
    expect(() => createTokenCipher('   ')).toThrow(
      'Token encryption key must be at least 32 characters'
    );
    expect(() => createTokenCipher('too-short-key')).toThrow(
      'Token encryption key must be at least 32 characters'
    );
  });

  it('should reject malformed payloads', () => {
    expect(() => cipher.decrypt('not-a-valid-payload')).toThrow('Invalid encrypted token payload');
    expect(() => cipher.decrypt('v2.a.b.c')).toThrow('Invalid encrypted token payload');
    expect(() => cipher.decrypt('v1.a.b.c')).toThrow('Invalid encrypted token payload');
  });
});
