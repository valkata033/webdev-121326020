import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api.mjs';

export const formats = { ONLINE: 'Онлайн', IN_PERSON: 'Присъствено' };
const dateFormat = new Intl.DateTimeFormat('bg-BG', { dateStyle: 'medium', timeStyle: 'short' });
export const formatDate = (date) => dateFormat.format(new Date(date));

export function useLoad(paths) {
  const key = JSON.stringify(paths);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState({ key: null });
  useEffect(() => {
    const controller = new AbortController();
    const requested = JSON.parse(key);
    Promise.all(requested.map((path) => api(path, { signal: controller.signal })))
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, revision, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key, revision, error });
      });
    return () => controller.abort();
  }, [key, revision]);
  return {
    ...(result.key === key && result.revision === revision ? result : { pending: true }),
    reload: () => setRevision((value) => value + 1),
  };
}

export function Heading({ title, children }) {
  const heading = useRef(null);
  useEffect(() => {
    document.title = title + ' · Study Groups';
    heading.current.focus();
  }, [title]);
  return <div className="heading"><h1 ref={heading} tabIndex={-1}>{title}</h1>{children}</div>;
}

export function Feedback({ error, success, loading }) {
  return <>
    {error && <p className="feedback error" role="alert">{error.message ?? error}</p>}
    {success && <p className="feedback success" role="status">{success}</p>}
    {loading && <p className="feedback" role="status">{loading}</p>}
  </>;
}

export function LoadState({ resource, cards = false, heading, children }) {
  if (resource.error) return <div className="panel stack">
    <Feedback error={resource.error} />
    <button className="button secondary fit" onClick={resource.reload}>Опитайте отново</button>
  </div>;
  if (resource.pending) return <div className="stack" aria-busy="true">
    {heading ? <div className="results-heading"><h2>{heading}</h2><p role="status">Зареждане…</p></div>
      : <p role="status">Зареждане…</p>}
    <div className={cards ? 'cards' : 'stack'} aria-hidden="true">
      {Array.from({ length: cards ? 3 : 1 }, (_, index) => <div key={index} className="panel skeleton" />)}
    </div>
  </div>;
  return children(resource.data);
}

export function Empty({ title, children }) {
  return <div className="panel empty stack"><h2>{title}</h2>{children}</div>;
}

export function FormatOptions() {
  return Object.entries(formats).map(([value, name]) => <option key={value} value={value}>{name}</option>);
}

export function GroupCard({ group, subject, user, mine }) {
  const next = group.studySessions.find((session) => new Date(session.startsAt) > new Date());
  return <article className="group-card">
    <div className="card-top">
      <span className="subject-mark" aria-hidden="true">{(subject ?? group.title).slice(0, 2).toUpperCase()}</span>
      <span className="pill">{formats[group.format]}</span>
    </div>
    <div>
      <p className="muted subject">{subject}</p>
      <h2><Link to={'/groups/' + encodeURIComponent(group.id)}>{group.title}</Link></h2>
      <p className="muted next-session">{next ? 'Следваща среща: ' + formatDate(next.startsAt) : 'Няма предстояща среща'}</p>
    </div>
    <div className="card-footer">
      <span className={group.availableSeats ? 'availability' : 'muted'}>
        {group.availableSeats ? 'Свободни места: ' + group.availableSeats : 'Запълнена'}
      </span>
      {mine && <span className="muted">{group.organizerId === user.id ? 'Организирате' : 'Участвате'}</span>}
    </div>
  </article>;
}
