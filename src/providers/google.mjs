import { createHash } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { withDeadline } from '../deadline.mjs';

export function googleProvider({ clientId, clientSecret, callbackUrl } = {}, { request = fetch, verify } = {}) {
  if (!clientId || !clientSecret || !callbackUrl) return null;
  const callback = new URL(callbackUrl);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(callback.hostname);
  if ((callback.protocol !== 'https:' && !(local && callback.protocol === 'http:'))
      || callback.pathname !== '/api/auth/google/callback'
      || callback.username || callback.password || callback.search || callback.hash) {
    throw new Error('Invalid GOOGLE_CALLBACK_URL.');
  }
  const client = new OAuth2Client(clientId);
  const verifyIdToken = verify ?? ((options) => client.verifyIdToken(options));
  return {
    authorizationUrl({ state, nonce, verifier, linking }) {
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({
        client_id: clientId, redirect_uri: callback.href, response_type: 'code',
        scope: 'openid email', state, nonce,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        ...(linking ? { prompt: 'select_account' } : {}),
      });
      return url.href;
    },
    exchange(code, { verifier }) {
      return withDeadline(8_000, async (signal) => {
        const response = await request('https://oauth2.googleapis.com/token', {
          method: 'POST', signal, redirect: 'error',
          body: new URLSearchParams({
            client_id: clientId, client_secret: clientSecret, redirect_uri: callback.href,
            grant_type: 'authorization_code', code, code_verifier: verifier,
          }),
        });
        if (!response.ok) throw new Error('Google token exchange failed.');
        const { id_token: idToken } = await response.json();
        if (typeof idToken !== 'string') throw new Error('No Google ID token.');
        // Verifies Google signature, issuer, expiration and audience using Google's public keys.
        const ticket = await verifyIdToken({ idToken, audience: clientId });
        const claims = ticket.getPayload();
        return {
          subject: claims.sub, email: claims.email, verified: claims.email_verified,
          nonce: claims.nonce, authorizedParty: !claims.azp || claims.azp === clientId,
        };
      });
    },
  };
}
