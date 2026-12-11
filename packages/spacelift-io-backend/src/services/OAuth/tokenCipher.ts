import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';

export type TokenCipher = {
  encrypt: (plaintext: string) => string;
  decrypt: (payload: string) => string;
};

/**
 * Encrypts tokens at rest with AES-256-GCM. The payload format is
 * `iv.authTag.ciphertext`, each part base64-encoded.
 */
export function createTokenCipher(secret: string): TokenCipher {
  const key = createHash('sha256').update(secret).digest();

  return {
    encrypt: plaintext => {
      const iv = randomBytes(12);
      const cipher = createCipheriv(ALGORITHM, key, iv);
      const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64')).join('.');
    },
    decrypt: payload => {
      const [iv, authTag, ciphertext] = payload.split('.').map(part => Buffer.from(part, 'base64'));
      const decipher = createDecipheriv(ALGORITHM, key, iv);
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    },
  };
}
