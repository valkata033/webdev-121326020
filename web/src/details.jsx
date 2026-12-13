import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, groupPath } from './api.mjs';
import { Empty, Feedback, FormatOptions, Heading, LoadState, formatDate, formats, useLoad } from './ui.jsx';

export function GroupDetails({ id, user }) {
  const path = groupPath(id);
  const resource = useLoad([path, '/subjects']);
  const navigate = useNavigate();
  const location = useLocation();
  const [action, setAction] = useState({});

  async function mutate(suffix, options, success, redirect) {
    setAction({ pending: true });
    try {
      await api(path + suffix, options);
      if (redirect) {
        navigate(redirect, { replace: true, state: { notice: success } });
      } else {
        setAction({ success });
        resource.reload();
      }
    } catch (error) {
      setAction({ error });
      if (error.status === 409 || error.status === 403 || error.status === 404) resource.reload();
    }
  }

  return <div className="stack page-stack">
    <Link className="back" to="/">← Към каталога</Link>
    <Feedback error={action.error} success={action.success ?? (!action.pending && location.state?.notice)}
      loading={action.pending && 'Запазване на промените…'} />
    <LoadState resource={resource}>{([group, subjects]) =>
      <GroupContent group={group} subject={subjects.find((item) => item.id === group.subjectId)?.name}
        user={user} pending={action.pending} mutate={mutate} />}</LoadState>
  </div>;
}

function GroupContent({ group, subject, user, pending, mutate }) {
  const organizer = group.participants.find(({ id }) => id === group.organizerId);
  const owner = group.organizerId === user.id;
  const member = group.participants.some(({ id }) => id === user.id);
  const transfers = group.participants.filter(({ id }) => id !== user.id);
  const [editor, setEditor] = useState(null);
  const [confirmGroup, setConfirmGroup] = useState(false);
  const [confirmSession, setConfirmSession] = useState(null);
  const path = groupPath(group.id);

  return <>
    <section className="panel detail-header">
      <div className="stack compact">
        <p className="muted subject">{subject}</p>
        <Heading title={group.title} />
        <p><span className="pill">{formats[group.format]}</span></p>
      </div>
      <dl className="metrics">
        <div><dt>Свободни места</dt><dd>{group.availableSeats}</dd></div>
        <div><dt>Капацитет</dt><dd>{group.capacity}</dd></div>
      </dl>
    </section>
    <div className="detail-grid">
      <section className="panel stack">
        <div className="section-heading">
          <h2>Учебни срещи</h2>
          {owner && <button className="button secondary" onClick={() => setEditor({})} disabled={pending}>+ Нова среща</button>}
        </div>
        {editor && owner && <SessionForm key={editor.id ?? 'new'} session={editor} pending={pending}
          cancel={() => setEditor(null)} save={(body) => mutate(editor.id ? '/sessions/' + editor.id : '/sessions',
            { method: editor.id ? 'PUT' : 'POST', body }, editor.id ? 'Срещата е обновена.' : 'Срещата е насрочена.')} />}
        {group.studySessions.length ? <ul className="meeting-list">
          {group.studySessions.map((session) => <li className="meeting stack compact" key={session.id}>
            <p className="subject">{formats[session.format]}</p>
            <p><strong><time dateTime={session.startsAt}>{formatDate(session.startsAt)}</time></strong>
              {' – '}<time dateTime={session.endsAt}>{formatDate(session.endsAt)}</time></p>
            {session.location && <p className="muted">{session.location}</p>}
            {session.link && <a className="fit" href={session.link}>Линк към срещата</a>}
            {owner && <div className="actions">
              <button className="button plain" disabled={pending} onClick={() => setEditor(session)}>Редактирай срещата</button>
              <button className="button danger" disabled={pending} onClick={() => setConfirmSession(session.id)}>Отмени срещата</button>
            </div>}
            {confirmSession === session.id && owner && <div className="stack compact">
              <p>Потвърдете отмяната на тази среща.</p>
              <div className="actions">
                <button className="button danger" disabled={pending} onClick={() =>
                  mutate('/sessions/' + session.id, { method: 'DELETE' }, 'Срещата е отменена.')}>Потвърди отмяната</button>
                <button className="button plain" onClick={() => setConfirmSession(null)}>Назад</button>
              </div>
            </div>}
          </li>)}
        </ul> : <Empty title="Няма насрочени срещи"><p>{owner ? 'Добавете първата учебна среща.' : 'Организаторът може да насрочи следващата среща.'}</p></Empty>}
      </section>

      <aside className="stack">
        <section className="panel stack">
          <h2>Членство</h2>
          <p>Организатор: <strong>{organizer?.label}</strong></p>
          {owner ? <>
            <p className="muted">За да напуснете, прехвърлете ролята си или изтрийте групата.</p>
            <Link to={path + '/edit'} className="button secondary">Редактирай групата</Link>
            {transfers.length > 0 && <form className="stack compact" onSubmit={(event) => {
              event.preventDefault();
              const userId = new FormData(event.currentTarget).get('organizer');
              mutate('/organizer', { method: 'PUT', body: { userId } }, 'Ролята е прехвърлена.');
            }}>
              <label>Нов организатор<select name="organizer" required defaultValue="">
                <option value="" disabled>Изберете участник</option>
                {transfers.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}
              </select></label>
              <button className="button secondary" disabled={pending}>Прехвърли ролята</button>
            </form>}
            {confirmGroup ? <div className="stack compact">
              <p>Групата и срещите ѝ ще бъдат изтрити.</p>
              <button className="button danger" disabled={pending} onClick={() =>
                mutate('', { method: 'DELETE' }, 'Групата е изтрита.', '/')}>Потвърди изтриването</button>
              <button className="button plain" onClick={() => setConfirmGroup(false)}>Назад</button>
            </div> : <button className="button danger" disabled={pending} onClick={() => setConfirmGroup(true)}>Изтрий групата</button>}
          </> : member ? <button className="button secondary" disabled={pending} onClick={() =>
            mutate('/members/me', { method: 'DELETE' }, 'Напуснахте групата.')}>Напусни групата</button>
            : group.availableSeats > 0 ? <button className="button primary" disabled={pending} onClick={() =>
              mutate('/members', { method: 'POST' }, 'Присъединихте се към групата.')}>Присъедини се</button>
              : <p className="muted">Групата е запълнена.</p>}
        </section>
        <section className="panel stack">
          <h2>Участници ({group.participants.length})</h2>
          <ul className="participant-list">{group.participants.map(({ id, label }) =>
            <li key={id}><span>{label}{id === user.id ? ' (вие)' : ''}</span>
              {id === group.organizerId && <span className="pill">Организатор</span>}</li>)}</ul>
        </section>
      </aside>
    </div>
  </>;
}

function asLocalInput(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function meetingTime(value, original) {
  if (original && value === asLocalInput(original)) return new Date(original);
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && asLocalInput(date) === value ? date : null;
}

function SessionForm({ session, save, cancel, pending }) {
  const [format, setFormat] = useState(session.format ?? 'ONLINE');
  const [error, setError] = useState(null);
  const heading = useRef(null);
  useEffect(() => heading.current.focus(), []);
  function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    const startsAt = meetingTime(body.startsAt, session.startsAt);
    const endsAt = meetingTime(body.endsAt, session.endsAt);
    if (!startsAt || !endsAt) return setError('Изберете съществуващ местен час.');
    if (!(startsAt < endsAt)) return setError('Краят на срещата трябва да е след началото.');
    setError(null);
    save({ ...body, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() });
  }
  return <form className="inset stack" onSubmit={submit}>
    <h3 ref={heading} tabIndex={-1}>{session.id ? 'Редактиране на среща' : 'Нова учебна среща'}</h3>
    <Feedback error={error} />
    <div className="form-grid">
      <label>Начало<input name="startsAt" type="datetime-local" defaultValue={asLocalInput(session.startsAt)} required /></label>
      <label>Край<input name="endsAt" type="datetime-local" defaultValue={asLocalInput(session.endsAt)} required /></label>
    </div>
    <label>Формат на срещата<select name="format" value={format} onChange={(event) => setFormat(event.target.value)}><FormatOptions /></select></label>
    {format === 'ONLINE'
      ? <label>Линк<input name="link" type="url" defaultValue={session.link ?? ''} required maxLength={2048} /></label>
      : <label>Място<input name="location" defaultValue={session.location ?? ''} required maxLength={200} /></label>}
    <div className="actions">
      <button className="button primary" disabled={pending}>Запази срещата</button>
      <button type="button" className="button plain" disabled={pending} onClick={cancel}>Отказ</button>
    </div>
  </form>;
}
