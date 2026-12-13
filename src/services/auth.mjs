import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { DomainError } from './errors.mjs';

const scrypt = promisify(derive);
const digest = (token) => createHash('sha256').update(token).digest('hex');
const normalize = (email) => email.trim().toLowerCase();
const dummyHash = '0'.repeat(32) + ':' + '0'.repeat(128);

export function authService(data) {
  return {
    async register({ email, password }) {
      const salt = randomBytes(16).toString('hex');
      const hash = (await scrypt(password, salt, 64)).toString('hex');
      const user = await data.createUser({ email: normalize(email), passwordHash: salt + ':' + hash });
      if (!user) throw new DomainError('conflict', 'Email is already registered.');
      return user;
    },
    async login({ email, password }) {
      const user = await data.userByEmail(normalize(email));
      const [salt, hash] = (user?.passwordHash ?? dummyHash).split(':');
      const actual = await scrypt(password, salt, 64);
      if (!timingSafeEqual(actual, Buffer.from(hash, 'hex')) || !user?.passwordHash) {
        throw new DomainError('unauthorized', 'Invalid email or password.');
      }
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await data.createSession({ tokenHash: digest(token), expiresAt, userId: user.id });
      return { token, expiresAt, user: { id: user.id, email: user.email } };
    },
    async authenticate(token) {
      const session = token && await data.session(digest(token));
      if (!session || session.expiresAt <= new Date()) {
        throw new DomainError('unauthorized', 'Sign in required.');
      }
      return session.user;
    },
    logout: (token) => data.deleteSession(digest(token)),
  };
}
