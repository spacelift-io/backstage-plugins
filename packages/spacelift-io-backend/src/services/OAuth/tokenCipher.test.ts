import { createTokenCipher } from './tokenCipher';

describe('createTokenCipher', () => {
  const cipher = createTokenCipher('a-long-test-secret');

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

    expect(() => createTokenCipher('another-secret').decrypt(payload)).toThrow();
  });

  it('should fail to decrypt a tampered payload', () => {
    const [iv, authTag, ciphertext] = cipher.encrypt('token').split('.');
    const tampered = Buffer.from(ciphertext, 'base64');
    tampered[0] ^= 0xff;

    expect(() => cipher.decrypt([iv, authTag, tampered.toString('base64')].join('.'))).toThrow();
  });

  it('should reject an empty encryption key', () => {
    expect(() => createTokenCipher('')).toThrow('Token encryption key must not be empty');
    expect(() => createTokenCipher('   ')).toThrow('Token encryption key must not be empty');
  });

  it('should reject malformed payloads', () => {
    expect(() => cipher.decrypt('not-a-valid-payload')).toThrow('Invalid encrypted token payload');
    expect(() => cipher.decrypt('a.b.c')).toThrow('Invalid encrypted token payload');
  });
});
