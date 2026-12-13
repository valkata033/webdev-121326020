import { withDeadline } from '../deadline.mjs';

const sofiaTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Sofia', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

function nextMeeting(group, now) {
  return group.studySessions.find((meeting) => new Date(meeting.startsAt).getTime() >= now);
}

function preferredTime(next, windows) {
  if (!next || windows.length === 0) return false;
  const time = sofiaTime.format(new Date(next.startsAt));
  return windows.some(({ start, end }) => start < end
    ? start <= time && time < end
    : time >= start || time < end);
}

function rank(groups, prefs, now) {
  return groups.filter(({ availableSeats }) => availableSeats > 0).map((group) => {
    const next = nextMeeting(group, now);
    return {
      group, next,
      formatMatch: Number(group.format === prefs.format),
      timeMatch: Number(preferredTime(next, prefs.windows)),
    };
  }).sort((a, b) => b.formatMatch - a.formatMatch || b.timeMatch - a.timeMatch
    || (a.next ? new Date(a.next.startsAt).getTime() : Infinity) - (b.next ? new Date(b.next.startsAt).getTime() : Infinity)
    || a.group.id.localeCompare(b.group.id));
}

function resolveResult(result, offered, current) {
  const ids = result?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 3
      || new Set(ids).size !== ids.length || !ids.every((id) => offered.has(id))) {
    return { failure: 'invalid_candidate_ids' };
  }
  const visible = new Map(current.map(({ group }) => [group.id, group]));
  const groups = ids.map((id) => visible.get(offered.get(id)));
  return groups.every(Boolean) ? { groups } : { failure: 'stale_candidates' };
}

function fallback(groups) {
  return { source: 'local', groups: groups.slice(0, 3).map(({ group }) => group) };
}

export function recommendationService(data, model, { timeoutMs = 8_000, now = Date.now } = {}) {
  return async function recommend(userId, preferences) {
    const available = async () => rank(await data.groups({
      subjectId: preferences.subjectId, memberships: { none: { userId } },
    }), preferences, now());
    const subject = await data.subject(preferences.subjectId);
    if (!subject) return fallback([]);
    const candidates = await available();
    if (!model || !preferences.allowProvider || !candidates.length) return fallback(candidates);
    const offered = new Map();
    const examples = candidates.slice(0, 20).map(({ group, next }, index) => {
      const id = 'c' + (index + 1);
      offered.set(id, group.id);
      return {
        id, format: group.format,
        next: next ? { startsAt: next.startsAt, sofiaTime: sofiaTime.format(new Date(next.startsAt)) } : null,
      };
    });
    let result;
    const started = performance.now();
    try {
      result = await withDeadline(timeoutMs, (signal) => model.rank({
        subject: subject.name, format: preferences.format, windows: preferences.windows,
        timeZone: 'Europe/Sofia', candidates: examples,
      }, { signal }));
    } catch (error) {
      model.reportFailure?.(error, Math.round(performance.now() - started));
      return { ...fallback(await available()), providerFailed: true };
    }
    const elapsedMs = Math.round(performance.now() - started);
    const current = await available();
    const { groups, failure } = resolveResult(result, offered, current);
    if (groups) return { source: 'model', groups };
    model.reportFailure?.(failure, elapsedMs);
    return { ...fallback(current), providerFailed: true };
  };
}
