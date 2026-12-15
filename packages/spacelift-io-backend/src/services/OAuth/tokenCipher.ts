import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const PAYLOAD_VERSION = 'v1';
const HKDF_INFO = 'spacelift-backstage-oauth-tokens';
const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const MIN_KEY_LENGTH = 32;

export type TokenCipher = {
  encrypt: (plaintext: string) => string;
  decrypt: (payload: string) => string;
};

/**
 * Encrypts tokens at rest with AES-256-GCM using an HKDF-derived key.
 * Payload format: `v1.iv.authTag.ciphertext` (each binary part base64-encoded).
 */
export function createTokenCipher(secret: string): TokenCipher {
  if (secret.trim().length < MIN_KEY_LENGTH) {
    throw new Error(`Token encryption key must be at least ${MIN_KEY_LENGTH} characters`);
  }

  const key = Buffer.from(
    hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), Buffer.from(HKDF_INFO), KEY_LENGTH)
  );

  return {
    encrypt: plaintext => {
      const iv = randomBytes(IV_LENGTH);
      const cipher = createCipheriv(ALGORITHM, key, iv);
      const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const encoded = [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64'));
      return [PAYLOAD_VERSION, ...encoded].join('.');
    },
    decrypt: payload => {
      const parts = payload.split('.');
      if (parts.length !== 4 || parts[0] !== PAYLOAD_VERSION) {
        throw new Error('Invalid encrypted token payload');
      }
      const [iv, authTag, ciphertext] = parts.slice(1).map(part => Buffer.from(part, 'base64'));
      if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
        throw new Error('Invalid encrypted token payload');
      }
      const decipher = createDecipheriv(ALGORITHM, key, iv);
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    },
  };
}
