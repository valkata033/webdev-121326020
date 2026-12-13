import { digest, normalize } from './auth.mjs';
import { DomainError } from './errors.mjs';

const valid = (token) => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

export function mcpAuthService(data) {
  return {
    async authenticate(token) {
      const credential = valid(token) && await data.mcpCredential(digest(token));
      if (!credential || credential.expiresAt <= new Date()) {
        throw new DomainError('unauthorized', 'An active MCP_TOKEN is required.');
      }
      return credential.user;
    },
    async configure(email, token, revoke) {
      const user = await data.userByEmail(normalize(email));
      if (!user) throw new DomainError('missing', 'Account not found.');
      if (revoke) return data.revokeMcpCredential(user.id);
      if (!valid(token)) throw new DomainError('invalid', 'Generate MCP_TOKEN from 32 random bytes in base64url.');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      return data.setMcpCredential(user.id, digest(token), expiresAt);
    },
  };
}
