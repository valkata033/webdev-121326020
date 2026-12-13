import { digest, normalize, randomToken } from './auth.mjs';
import { DomainError } from './errors.mjs';

const providerName = 'google';
export const oauthLifetime = 5 * 60 * 1000;

export function googleAuthService(data, auth, provider) {
  async function start(sessionHash = null) {
    const state = randomToken();
    const flow = { verifier: randomToken(), nonce: randomToken() };
    await data.saveOAuthFlow({
      ...flow, stateHash: digest(state), sessionHash, expiresAt: new Date(Date.now() + oauthLifetime),
    });
    return { state, url: provider.authorizationUrl({ state, ...flow, linking: !!sessionHash }) };
  }

  return {
    start,
    async startLink(token, password) {
      const user = await auth.authenticate(token);
      await auth.verifyPassword(user.email, password);
      return start(digest(token));
    },
    async complete({ state, browserState, code, token }) {
      if (!state || state !== browserState || !code) return { code: 'invalid' };
      const flow = await data.consumeOAuthFlow(digest(state));
      if (!flow || flow.expiresAt <= new Date()) return { code: 'invalid' };

      let linkingUser;
      if (flow.sessionHash) {
        if (!token || digest(token) !== flow.sessionHash) return { code: 'invalid' };
        try {
          linkingUser = await auth.authenticate(token);
        } catch (error) {
          if (!(error instanceof DomainError)) throw error;
          return { code: 'invalid' };
        }
      }

      let claims;
      try {
        claims = await provider.exchange(code, flow);
      } catch {
        return { code: 'unavailable' };
      }
      if (!claims.authorizedParty || claims.nonce !== flow.nonce || claims.verified !== true
          || typeof claims.subject !== 'string' || !claims.subject || claims.subject.length > 255
          || typeof claims.email !== 'string' || claims.email.length > 254
          || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email)) return { code: 'invalid' };

      const email = normalize(claims.email);
      const existing = await data.identityUser(providerName, claims.subject);
      if (linkingUser) {
        if (linkingUser.email !== email) return { code: 'conflict' };
        if (existing) return { code: existing.id === linkingUser.id ? 'linked' : 'conflict' };
        if (await data.linkIdentity(linkingUser.id, providerName, claims.subject)) return { code: 'linked' };
        const winner = await data.identityUser(providerName, claims.subject);
        return { code: winner?.id === linkingUser.id ? 'linked' : 'conflict' };
      }

      if (existing) return { code: 'signed-in', session: await auth.issueSession(existing) };
      // The unique email constraint prevents account creation from silently linking an existing account.
      const user = await data.createExternalUser(email, providerName, claims.subject);
      if (user) return { code: 'signed-in', session: await auth.issueSession(user) };
      const winner = await data.identityUser(providerName, claims.subject);
      return winner
        ? { code: 'signed-in', session: await auth.issueSession(winner) }
        : { code: 'link-required' };
    },
  };
}
