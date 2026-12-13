import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, groupPath } from './api.mjs';
import { Empty, Feedback, FormatOptions, GroupCard, Heading, LoadState, useLoad } from './ui.jsx';
import { GoogleLogin, Recommendations } from './integrations.jsx';

export function AuthPage({ register = false, onLogin, notice }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [state, setState] = useState({});
  const [email, setEmail] = useState(location.state?.email ?? '');
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setState({ pending: true });
    try {
      if (register) {
        await api('/auth/register', { method: 'POST', body });
        navigate('/login', { state: { notice: 'Профилът е създаден. Влезте с новата си парола.', email: body.email } });
      } else {
        const account = await api('/auth/login', { method: 'POST', body });
        navigate(location.state?.from ?? '/', { replace: true });
        onLogin(account);
      }
    } catch (error) {
      setState({ error });
    }
  }

  return <div className="auth-layout">
    <section className="auth-intro">
      <p className="auth-kicker">Учебни групи · ТУ-София</p>
      <p className="auth-headline">Учете заедно.</p>
      <p>Открийте група по вашата дисциплина, намерете свободно място и планирайте следващата си среща.</p>
      <div className="auth-decoration" aria-hidden="true"><i /><i /><i /></div>
    </section>
    <section className="panel auth-panel stack">
      <Heading title={register ? 'Създайте профил' : 'Вход'} />
      <Feedback error={state.error} success={location.state?.notice ?? notice} />
      <form className="stack" onSubmit={submit}>
        <label>Имейл<input name="email" type="email" autoComplete="username" value={email}
          onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></label>
        <label>Парола<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
          minLength={register ? 8 : undefined} maxLength={128} required aria-describedby={register ? 'password-help' : undefined} /></label>
        {register && <p className="muted hint" id="password-help">Поне 8 знака.</p>}
        <button className="button primary" disabled={state.pending}>
          {state.pending ? 'Изпращане…' : register ? 'Регистрация' : 'Вход'}
        </button>
      </form>
      {!register && <GoogleLogin />}
      <p className="muted">{register ? 'Имате профил? ' : 'Нямате профил? '}
        <Link to={register ? '/login' : '/register'}>{register ? 'Влезте' : 'Регистрирайте се'}</Link>
      </p>
    </section>
  </div>;
}

const initialFilters = { q: '', subjectId: '', format: '' };

export function Catalogue({ user, mine = false }) {
  const [filters, setFilters] = useState(initialFilters);
  const location = useLocation();
  const subjects = useLoad(['/subjects']);
  const params = new URLSearchParams(Object.entries({ subjectId: filters.subjectId, format: filters.format }).filter(([, value]) => value));
  const resource = useLoad([mine ? '/groups/mine' : '/groups?' + params]);
  const names = new Map((subjects.data?.[0] ?? []).map(({ id, name }) => [id, name]));
  const query = filters.q.trim().toLocaleLowerCase('bg');

  function change(event) {
    const { name, value } = event.target;
    setFilters((current) => ({ ...current, [name]: value }));
  }
  return <div className="stack page-stack">
    <section className={mine ? 'simple-heading' : 'hero'}>
      <Heading title={mine ? 'Моите групи' : 'Учебни групи'}>
        <p>{mine ? 'Групите, които организирате или в които участвате.' : 'Намерете учебна група по дисциплина и формат или създайте своя.'}</p>
      </Heading>
      <Link className={mine ? 'button primary' : 'button white'} to="/groups/new">+ Нова група</Link>
    </section>
    <Feedback success={location.state?.notice} />
    {!mine && <section className="panel filters" aria-label="Филтри на каталога">
      <label>Търсене<input type="search" name="q" value={filters.q} onChange={change} placeholder="Име на група или дисциплина" /></label>
      <label>Дисциплина<select name="subjectId" value={filters.subjectId} onChange={change} disabled={subjects.pending || !!subjects.error}>
        <option value="">{subjects.pending ? 'Зареждане…' : 'Всички дисциплини'}</option>
        {[...names].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Формат<select name="format" value={filters.format} onChange={change}>
        <option value="">Всички формати</option><FormatOptions />
      </select></label>
      {Object.values(filters).some(Boolean) && <button className="button plain fit" onClick={() => setFilters(initialFilters)}>Изчисти</button>}
    </section>}
    {subjects.error && <div className="panel stack"><Feedback error={subjects.error} />
      <button className="button secondary fit" onClick={subjects.reload}>Презареди дисциплините</button></div>}
    <section className="stack" aria-label="Списък с групи">
      <LoadState resource={resource} cards heading={mine ? 'Членства' : 'Каталог'}>{([groups]) => {
        const visible = groups.filter((group) => !query ||
          [group.title, names.get(group.subjectId)].some((value) => value?.toLocaleLowerCase('bg').includes(query)));
        return <>
          <div className="results-heading"><h2>{mine ? 'Членства' : 'Каталог'}</h2><p className="muted" role="status">Брой групи: {visible.length}</p></div>
          {visible.length ? <div className="cards">{visible.map((group) =>
            <GroupCard key={group.id} group={group} subject={names.get(group.subjectId)} user={user} mine={mine} />)}</div>
            : <Empty title={mine ? 'Все още нямате групи' : 'Няма намерени групи'}>
              {mine ? <Link to="/">Разгледайте каталога</Link>
                : <p>{Object.values(filters).some(Boolean) ? 'Променете търсенето или филтрите.' : 'Създайте първата учебна група.'}</p>}
            </Empty>}
        </>;
      }}</LoadState>
    </section>
    {!mine && <Recommendations subjects={names} user={user} />}
  </div>;
}

export function GroupEditor({ id, user }) {
  const resource = useLoad(id ? ['/subjects', groupPath(id)] : ['/subjects']);
  return <div className="stack narrow">
    <Link className="back" to={id ? groupPath(id) : '/'}>← {id ? 'Към групата' : 'Към каталога'}</Link>
    <Heading title={id ? 'Редактиране на група' : 'Нова учебна група'} />
    <LoadState resource={resource}>{([subjects, group]) => {
      if (group && group.organizerId !== user.id) return <Feedback error="Само организаторът може да редактира групата." />;
      if (!subjects.length) return <Empty title="Няма налични дисциплини"><p>Добавете дисциплини в базата, преди да създадете група.</p></Empty>;
      return <GroupForm subjects={subjects} group={group} />;
    }}</LoadState>
  </div>;
}

function GroupForm({ subjects, group }) {
  const navigate = useNavigate();
  const [state, setState] = useState({});
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    body.capacity = Number(body.capacity);
    setState({ pending: true });
    try {
      const saved = await api(group ? groupPath(group.id) : '/groups', { method: group ? 'PATCH' : 'POST', body });
      navigate(groupPath(saved.id), { state: { notice: group ? 'Промените са запазени.' : 'Групата е създадена.' } });
    } catch (error) {
      setState({ error });
    }
  }
  return <form className="panel stack" onSubmit={submit}>
    <Feedback error={state.error} />
    <label>Име на групата<input name="title" defaultValue={group?.title} maxLength={200} required /></label>
    <label>Дисциплина<select name="subjectId" defaultValue={group?.subjectId ?? ''} required>
      <option value="" disabled>Изберете дисциплина</option>
      {subjects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <div className="form-grid">
      <label>Формат<select name="format" defaultValue={group?.format ?? 'IN_PERSON'}><FormatOptions /></select></label>
      <label>Капацитет<input name="capacity" type="number" defaultValue={group?.capacity ?? 4}
        min={group ? group.capacity - group.availableSeats : 1} max={2147483647} required /></label>
    </div>
    <div className="actions">
      <button className="button primary" disabled={state.pending}>{state.pending ? 'Запазване…' : 'Запази групата'}</button>
      <Link className="button secondary" to={group ? groupPath(group.id) : '/'}>Отказ</Link>
    </div>
  </form>;
}
