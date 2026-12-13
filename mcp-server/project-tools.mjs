import { DomainError } from '../src/services/errors.mjs';

const subject = { type: 'string', minLength: 1, maxLength: 200 };
const mode = { type: 'string', enum: ['ONLINE', 'IN_PERSON'] };
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const projectTools = [
  {
    name: 'search_study_groups',
    description: 'List visible study groups, optionally filtered by subject ID and meeting format.',
    inputSchema: schema({ subjectId: subject, format: mode }),
  },
  {
    name: 'list_my_study_groups',
    description: 'List study groups organized or joined by the account authenticated with MCP_TOKEN.',
    inputSchema: schema({}),
  },
  {
    name: 'join_study_group',
    description: 'Join one group as the authenticated account if a seat is available.',
    inputSchema: schema({ groupId: subject }, ['groupId']),
  },
];

function validate(tool, args) {
  const { properties, required } = tool.inputSchema;
  if (!args || typeof args !== 'object' || Array.isArray(args)
      || required.some((key) => !Object.hasOwn(args, key))
      || Object.entries(args).some(([key, value]) => !Object.hasOwn(properties, key)
        || typeof value !== 'string' || value.length > 200 || !value.trim()
        || (key === 'format' && !mode.enum.includes(value)))) {
    throw new DomainError('invalid', 'Invalid tool arguments.');
  }
}

function summary({ id, title, subjectId, format, availableSeats, capacity }) {
  return { id, title, subjectId, format, availableSeats, capacity };
}

export async function callProjectTool(tool, args, services, token) {
  const user = await services.mcpAuth.authenticate(token);
  validate(tool, args);
  if (tool.name === 'search_study_groups') {
    const filters = { ...args };
    if (filters.subjectId !== undefined) filters.subjectId = filters.subjectId.trim();
    return (await services.study.groups(filters)).map(summary);
  }
  if (tool.name === 'list_my_study_groups') return (await services.study.mine(user.id)).map(summary);
  const groupId = args.groupId.trim();
  await services.study.join(groupId, user.id);
  return { groupId, joined: true };
}
