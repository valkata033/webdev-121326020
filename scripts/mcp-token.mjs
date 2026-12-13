import { close, mcpAuth } from '../src/runtime.mjs';
import { DomainError } from '../src/services/errors.mjs';

const [action, email] = process.argv.slice(2);
try {
  if (!['set', 'revoke'].includes(action) || !email) {
    throw new DomainError('invalid', 'Usage: npm run mcp:token -- set|revoke ACCOUNT_EMAIL');
  }
  await mcpAuth.configure(email, process.env.MCP_TOKEN, action === 'revoke');
  console.log(action === 'set' ? 'MCP credential saved for seven days.' : 'MCP credential revoked.');
} catch (error) {
  console.error(error instanceof DomainError ? error.message : 'Could not change the MCP credential.');
  process.exitCode = 1;
} finally {
  await close();
}
