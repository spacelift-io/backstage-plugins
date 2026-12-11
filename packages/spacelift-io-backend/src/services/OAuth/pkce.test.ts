import { createCodeChallenge, createCodeVerifier, createState } from './pkce';

describe('pkce', () => {
  it('should create a verifier of 43 unreserved characters', () => {
    const verifier = createCodeVerifier();

    expect(verifier).toHaveLength(43);
    expect(verifier).toMatch(/^[A-Za-z0-9\-_]+$/);
  });

  it('should create a different verifier every time', () => {
    expect(createCodeVerifier()).not.toEqual(createCodeVerifier());
  });

  it('should match the S256 example from RFC 7636 appendix B', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

    expect(createCodeChallenge(verifier)).toEqual('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('should create unguessable state values', () => {
    const state = createState();

    expect(state).toMatch(/^[A-Za-z0-9\-_]+$/);
    expect(state).not.toEqual(createState());
  });
});
