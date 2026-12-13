import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from './api.mjs';
import { Feedback, Heading } from './ui.jsx';
import { AuthPage, Catalogue, GroupEditor } from './pages.jsx';
import { GroupDetails } from './details.jsx';
import { Account } from './integrations.jsx';
import './style.css';

function Brand() {
  return <Link to="/" className="brand">
    <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
    <span>Study Groups<small>ТУ-София</small></span>
  </Link>;
}

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [session, setSession] = useState({ loading: true });
  const [attempt, setAttempt] = useState(0);
  const [logout, setLogout] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    api('/auth/me', { signal: controller.signal }).then((user) => {
      if (!controller.signal.aborted) setSession({ user });
    }).catch((error) => {
      if (!controller.signal.aborted) setSession(error.status === 401 ? {} : { error });
    });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    function expire() {
      setSession({ notice: 'Сесията изтече. Влезте отново.' });
      navigate('/login', { replace: true });
    }
    window.addEventListener('session-expired', expire);
    return () => window.removeEventListener('session-expired', expire);
  }, [navigate]);

  async function signOut() {
    setLogout({ pending: true });
    try {
      await api('/auth/logout', { method: 'POST' });
      setSession({ notice: 'Излязохте от профила си.' });
      navigate('/login', { replace: true });
    } catch (error) {
      if (error.status !== 401) return setLogout({ error });
    }
    setLogout({});
  }

  const user = session.user;
  const protectedPage = (element) => user ? element
    : <Navigate to="/login" replace state={{ from: location.pathname }} />;

  if (session.loading) return <main className="container main">
    <Feedback loading="Проверка на сесията…" />
  </main>;

  return <>
    <a className="skip" href="#main">Към съдържанието</a>
    <header className="site-header">
      <div className="container header-content">
        <Brand />
        {user && <>
          <nav aria-label="Основна навигация">
            <NavLink end to="/">Каталог</NavLink>
            <NavLink to="/my-groups">Моите групи</NavLink>
          </nav>
          <div className="account">
            <Link className="account-name" to="/account" aria-label={'Профил · ' + user.email}>{user.email}</Link>
            <button type="button" className="button plain" disabled={logout.pending} onClick={signOut}>
              {logout.pending ? 'Излизане…' : 'Изход'}
            </button>
          </div>
        </>}
      </div>
    </header>
    <main id="main" className="container main" tabIndex={-1}>
      <Feedback error={logout.error} />
      {session.error && <section className="panel stack">
        <Heading title="Връзка със сървъра" />
        <Feedback error={session.error} />
        <button className="button secondary fit" onClick={() => {
          setSession({ loading: true });
          setAttempt((value) => value + 1);
        }}>Опитайте отново</button>
      </section>}
      {!session.error && <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthPage key="login" notice={session.notice}
          onLogin={(account) => setSession({ user: account })} />} />
        <Route path="/register" element={user ? <Navigate to="/" replace /> : <AuthPage key="register" register />} />
        <Route path="/" element={protectedPage(<Catalogue key="catalogue" user={user} />)} />
        <Route path="/my-groups" element={protectedPage(<Catalogue key="mine" user={user} mine />)} />
        <Route path="/account" element={protectedPage(<Account user={user} />)} />
        <Route path="/groups/new" element={protectedPage(<GroupEditor key="new" user={user} />)} />
        <Route path="/groups/:id" element={protectedPage(<GroupRoute user={user} />)} />
        <Route path="/groups/:id/edit" element={protectedPage(<GroupRoute user={user} edit />)} />
        <Route path="*" element={<div className="stack"><Heading title="Страницата не е намерена" /><Link to="/">Към началото</Link></div>} />
      </Routes>}
    </main>
    <footer className="site-footer"><div className="container">Study Groups <span>Технически университет – София</span></div></footer>
  </>;
}

function GroupRoute({ user, edit }) {
  const { id } = useParams();
  return edit ? <GroupEditor id={id} key={id} user={user} /> : <GroupDetails id={id} key={id} user={user} />;
}

createRoot(document.getElementById('root')).render(<BrowserRouter><App /></BrowserRouter>);
