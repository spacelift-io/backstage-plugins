import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export type TokenCipher = {
  encrypt: (plaintext: string) => string;
  decrypt: (payload: string) => string;
};

/**
 * Encrypts tokens at rest with AES-256-GCM. The payload format is
 * `iv.authTag.ciphertext`, each part base64-encoded.
 */
export function createTokenCipher(secret: string): TokenCipher {
  if (!secret.trim()) {
    throw new Error('Token encryption key must not be empty');
  }

  const key = createHash('sha256').update(secret).digest();

  return {
    encrypt: plaintext => {
      const iv = randomBytes(IV_LENGTH);
      const cipher = createCipheriv(ALGORITHM, key, iv);
      const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64')).join('.');
    },
    decrypt: payload => {
      const parts = payload.split('.');
      if (parts.length !== 3) {
        throw new Error('Invalid encrypted token payload');
      }
      const [iv, authTag, ciphertext] = parts.map(part => Buffer.from(part, 'base64'));
      if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
        throw new Error('Invalid encrypted token payload');
      }
      const decipher = createDecipheriv(ALGORITHM, key, iv);
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    },
  };
}
