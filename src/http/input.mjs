import { DomainError } from '../services/errors.mjs';

function invalid(message) {
  throw new DomainError('invalid', message);
}

export function string(value, field, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) invalid('Invalid ' + field + '.');
  return value.trim();
}

export function format(value) {
  if (value !== 'ONLINE' && value !== 'IN_PERSON') invalid('Invalid format.');
  return value;
}

export function credentials(body, register) {
  const email = string(body?.email, 'email', 254);
  const password = body?.password;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid('Invalid email.');
  if (typeof password !== 'string' || password.length < (register ? 8 : 1) || password.length > 128) {
    invalid('Invalid password.');
  }
  return { email, password };
}

export function groupInput(body, partial = false) {
  const fields = {
    title: (value) => string(value, 'title'),
    subjectId: (value) => string(value, 'subjectId'),
    format,
    capacity(value) {
      if (!Number.isInteger(value) || value < 1 || value > 2147483647) invalid('Invalid capacity.');
      return value;
    },
  };
  const input = {};
  for (const [field, validate] of Object.entries(fields)) {
    if (!partial || Object.hasOwn(body ?? {}, field)) input[field] = validate(body?.[field]);
  }
  if (!Object.keys(input).length) invalid('Provide at least one group field.');
  return input;
}

function date(value, field) {
  const text = string(value, field);
  const timestamp = new Date(text);
  const calendar = text.slice(0, 10);
  const utcDay = new Date(calendar + 'T00:00:00Z');
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(text)
      || Number.isNaN(timestamp.getTime()) || Number.isNaN(utcDay.getTime())
      || utcDay.toISOString().slice(0, 10) !== calendar) {
    invalid('Invalid ' + field + '. Use ISO 8601 with timezone.');
  }
  return timestamp;
}

export function sessionInput(body) {
  const mode = format(body?.format);
  const input = {
    format: mode,
    startsAt: date(body.startsAt, 'startsAt'),
    endsAt: date(body.endsAt, 'endsAt'),
  };
  if (mode === 'IN_PERSON') return { ...input, location: string(body.location, 'location') };
  const link = string(body.link, 'link', 2048);
  const url = URL.parse(link);
  if (!url || !['https:', 'http:'].includes(url.protocol)) invalid('Invalid meeting link.');
  return { ...input, link };
}

export function recommendationInput(body) {
  const subjectId = string(body?.subjectId, 'subjectId');
  const mode = body.format == null ? null : format(body.format);
  const windows = body.windows ?? [];
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!Array.isArray(windows) || windows.length > 5 || windows.some((window) =>
    typeof window?.start !== 'string' || typeof window?.end !== 'string'
    || !time.test(window.start) || !time.test(window.end) || window.start === window.end)) {
    invalid('Invalid preferred time windows.');
  }
  return { subjectId, format: mode, windows: windows.map(({ start, end }) => ({ start, end })),
    allowProvider: body.allowProvider === true };
}
