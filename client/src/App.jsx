import { useCallback, useEffect, useRef, useState } from 'react';
import { api, IMPORT_ACCEPT, IMPORT_HINT, MAX_IMPORT_BYTES } from './api.js';
import DocPage from './DocPage.jsx';

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const m = hash.match(/^#\/doc\/(\d+)/);
  return { docId: m ? Number(m[1]) : null };
}

export function go(path) {
  window.location.hash = path;
}

function Toasts({ toasts, dismiss }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismiss(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function formatWhen(iso) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString();
}

function Login({ users, onLogin }) {
  return (
    <div className="login">
      <div className="login-card">
        <div className="brand brand-lg">
          <span className="logo" aria-hidden="true" /> Ajaia Docs
        </div>
        <p className="muted">Demo sign-in: pick a seeded account. (Mock login: no passwords in this prototype.)</p>
        <div className="login-users">
          {users.map((u) => (
            <button key={u.email} className="login-user" onClick={() => onLogin(u.email)}>
              <span className="avatar">{u.name[0]}</span>
              <span>
                <strong>{u.name}</strong>
                <span className="muted small">{u.email}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function DocList({ lists, loading, onCreate, onImport, busy }) {
  const fileRef = useRef(null);
  const Section = ({ title, docs, shared, empty }) => (
    <section className="doc-section">
      <h2>
        {title} <span className="count">{docs.length}</span>
      </h2>
      {docs.length === 0 ? (
        <p className="empty">{empty}</p>
      ) : (
        <ul className="doc-grid">
          {docs.map((d) => (
            <li key={d.id}>
              <a className="doc-card" href={`#/doc/${d.id}`}>
                <span className="doc-icon" aria-hidden="true" />
                <span className="doc-title">{d.title}</span>
                <span className="muted small">
                  {shared ? `${d.owner} · ${d.role === 'view' ? 'view only' : 'can edit'}` : 'Edited'}{' '}
                  {shared ? '' : formatWhen(d.updatedAt)}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <main className="home">
      <div className="home-actions">
        <button className="btn btn-primary" onClick={onCreate} disabled={busy}>
          + New document
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
          Import file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={IMPORT_ACCEPT}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onImport(f);
          }}
        />
        <span className="muted small">{IMPORT_HINT}. Each import becomes a new editable document.</span>
      </div>
      {loading ? (
        <p className="muted">Loading documents…</p>
      ) : (
        <>
          <Section title="My documents" docs={lists.owned} empty="No documents yet. Create one or import a file." />
          <Section
            title="Shared with me"
            docs={lists.shared}
            shared
            empty="Nothing shared with you yet. When someone shares a document, it appears here."
          />
        </>
      )}
    </main>
  );
}

export default function App() {
  const { docId } = useHashRoute();
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const [users, setUsers] = useState([]);
  const [lists, setLists] = useState({ owned: [], shared: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((text, kind = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  useEffect(() => {
    api.demoUsers().then((r) => setUsers(r.users)).catch(() => {});
    api
      .me()
      .then((r) => setUser(r.user))
      .catch(() => setUser(null));
  }, []);

  const refresh = useCallback(async () => {
    try {
      setLists(await api.listDocs());
    } catch (e) {
      if (e.status === 401) setUser(null);
      else toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (user && !docId) refresh();
  }, [user, docId, refresh]);

  async function login(email) {
    try {
      const r = await api.login(email);
      setLoading(true);
      setUser(r.user);
      go('/');
      toast(`Signed in as ${r.user.name}`);
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function logout() {
    await api.logout().catch(() => {});
    setUser(null);
    go('/');
  }

  async function create() {
    setBusy(true);
    try {
      const r = await api.createDoc();
      go(`/doc/${r.document.id}`);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function importFile(file) {
    const ext = file.name.toLowerCase().match(/\.[^.]+$/)?.[0];
    if (!['.txt', '.md', '.docx'].includes(ext)) return toast(`Unsupported file type. ${IMPORT_HINT}.`, 'error');
    if (file.size > MAX_IMPORT_BYTES) return toast('File is too large (max 1 MB).', 'error');
    setBusy(true);
    try {
      const r = await api.importFile(file);
      toast(`Imported "${r.document.title}"`, 'success');
      go(`/doc/${r.document.id}`);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  if (user === undefined) return <div className="center muted">Loading…</div>;

  return (
    <>
      {user === null ? (
        <Login users={users} onLogin={login} />
      ) : (
        <div className="app">
          <header className="topbar">
            <a className="brand" href="#/">
              <span className="logo" aria-hidden="true" /> Ajaia Docs
            </a>
            <div className="userbox">
              <label className="muted small" htmlFor="user-switch">
                Signed in as
              </label>
              <select id="user-switch" value={user.email} onChange={(e) => login(e.target.value)}>
                {users.map((u) => (
                  <option key={u.email} value={u.email}>
                    {u.name} ({u.email})
                  </option>
                ))}
              </select>
              <button className="btn btn-ghost small" onClick={logout}>
                Sign out
              </button>
            </div>
          </header>
          {docId ? (
            <DocPage key={`${docId}-${user.id}`} id={docId} user={user} users={users} toast={toast} />
          ) : (
            <DocList lists={lists} loading={loading} onCreate={create} onImport={importFile} busy={busy} />
          )}
        </div>
      )}
      <Toasts toasts={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </>
  );
}
