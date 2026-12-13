import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from './api.mjs';
import { Feedback, FormatOptions, GroupCard, Heading, LoadState, useLoad } from './ui.jsx';

const googleMessages = {
  'link-required': 'Имате профил с този имейл. Влезте с паролата си, отворете „Профил“ и свържете Google изрично.',
  linked: 'Google акаунтът е свързан.',
  conflict: 'Този Google акаунт не може да бъде свързан с текущия профил.',
  invalid: 'Входът с Google е прекъснат или е изтекъл. Започнете отново.',
  unavailable: 'Google не успя да потвърди самоличността ви. Опитайте отново.',
  disabled: 'Входът с Google в момента не е настроен.',
};

function GoogleNotice() {
  const [query] = useSearchParams();
  const status = query.get('google');
  const message = Object.hasOwn(googleMessages, status) ? googleMessages[status] : null;
  return status === 'linked' ? <Feedback success={message} /> : <Feedback error={message} />;
}

export function GoogleLogin() {
  const status = useLoad(['/auth/google/status']);
  return <div className="stack compact google-login">
    <GoogleNotice />
    {status.data?.[0].enabled
      ? <a href="/api/auth/google/start" className="button secondary">Вход с Google</a>
      : !status.pending && <button className="button secondary" disabled>Вход с Google · недостъпен</button>}
  </div>;
}

export function Account({ user }) {
  const status = useLoad(['/auth/google/status']);
  const [state, setState] = useState({});
  async function connect(event) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get('password');
    setState({ pending: true });
    try {
      const flow = await api('/auth/google/link', { method: 'POST', body: { password } });
      window.location.assign(flow.url);
    } catch (error) {
      setState({ error });
    }
  }
  return <div className="stack narrow">
    <Link className="back" to="/">← Към каталога</Link>
    <Heading title="Профил"><p>{user.email}</p></Heading>
    <section className="panel stack">
      <h2>Свързване с Google</h2>
      <GoogleNotice />
      <LoadState resource={status}>{([config]) => config.enabled
        ? <form className="stack" onSubmit={connect}>
          <p>Потвърдете локалната си парола и изберете Google акаунта със същия имейл.</p>
          <Feedback error={state.error} />
          <label>Текуща парола<input name="password" type="password" autoComplete="current-password" required maxLength={128} /></label>
          <button className="button primary fit" disabled={state.pending}>{state.pending ? 'Проверка…' : 'Свържи Google'}</button>
        </form> : <p>Свързването с Google в момента не е настроено.</p>}</LoadState>
    </section>
  </div>;
}

export function Recommendations({ subjects, user }) {
  const [state, setState] = useState({});
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const start = fields.get('start');
    const end = fields.get('end');
    if (!!start !== !!end || (start && start === end)) {
      setState({ error: 'Въведете различни начален и краен час или оставете и двете полета празни.' });
      return;
    }
    const body = {
      subjectId: fields.get('subjectId'), format: fields.get('format') || null,
      windows: start ? [{ start, end }] : [], allowProvider: consent,
    };
    setConsent(false);
    setState({ pending: true });
    try {
      setState({ result: await api('/recommendations', { method: 'POST', body }) });
    } catch (error) {
      setState({ error });
    }
  }
  return <section className="panel stack" aria-label="Препоръки">
    <div className="section-heading">
      <h2>Препоръки за групи</h2>
      {!open && <button className="button secondary" onClick={() => setOpen(true)}>Настрой предпочитания</button>}
    </div>
    {open && <>
      {!subjects.size ? <p>Няма налични дисциплини.</p> : <form className="stack" onSubmit={submit}>
        <div className="form-grid">
          <label>Дисциплина за препоръки<select name="subjectId" required defaultValue="">
            <option value="" disabled>Изберете дисциплина</option>
            {[...subjects].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          <label>Предпочитан формат<select name="format"><option value="">Без предпочитание</option><FormatOptions /></select></label>
          <label>Удобен час от<input type="time" name="start" /></label>
          <label>Удобен час до<input type="time" name="end" /></label>
        </div>
        <p className="muted">Часовете са по софийско време.</p>
        <label className="consent"><input type="checkbox" name="allowProvider" checked={consent}
          onChange={(event) => setConsent(event.target.checked)} />
          Разрешавам за тази заявка да се изпратят дисциплината, форматът, часовете и данни за срещите с временни идентификатори към OpenAI.
        </label>
        <button className="button primary fit" disabled={state.pending}>{state.pending ? 'Подреждане…' : 'Покажи препоръки'}</button>
      </form>}
      <Feedback error={state.error} loading={state.pending && 'Подготвяме препоръките…'}
        success={state.result && (state.result.source === 'model' ? 'Предложения от модела.'
          : state.result.providerFailed ? 'Моделът не върна използваем резултат. Показваме локално подреждане.'
            : 'Локално подреждане.')} />
      {state.result && (state.result.groups.length ? <div className="cards">
        {state.result.groups.map((group) => <GroupCard key={group.id} group={group} subject={subjects.get(group.subjectId)} user={user} />)}
      </div> : <p>Няма подходящи групи със свободни места.</p>)}
    </>}
  </section>;
}
