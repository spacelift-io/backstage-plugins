import { createHash, randomBytes } from 'crypto';

// RFC 7636: the verifier is 43-128 unreserved characters. 32 random bytes encode to 43.
export const createCodeVerifier = (): string => randomBytes(32).toString('base64url');

// RFC 7636 S256 method: BASE64URL(SHA256(ASCII(code_verifier)))
export const createCodeChallenge = (codeVerifier: string): string =>
  createHash('sha256').update(codeVerifier).digest('base64url');

// Opaque, unguessable value that binds the callback to the browser flow that started it.
export const createState = (): string => randomBytes(32).toString('base64url');
