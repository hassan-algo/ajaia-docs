import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { api, ApiError, IMPORT_ACCEPT, IMPORT_HINT, MAX_IMPORT_BYTES } from './api.js';
import DocPage from './DocPage.jsx';
import ProfileMenu from './ProfileMenu.jsx';
import ThemeSwitch from './ThemeSwitch.jsx';
import { Avatar, Icon, timeAgo, useDismiss } from './ui.jsx';
import { ErrorScreen, kindFor, StandaloneError, useOnline } from './errors.jsx';

// Routes: "#/" (documents) and "#/doc/:id". Anything else, including a path other than "/", is not found.

// Noise that must not reach the user as "Something went wrong": browser layout warnings, cancelled or failed
// network calls (the offline banner covers those), and errors from other origins (extensions, injected scripts)
// that carry no stack or message we can use. Real uncaught app errors still show the toast.
function isBenignError(e) {
  const err = e?.reason ?? e?.error;
  const msg = String(err?.message || e?.message || (typeof err === 'string' ? err : '') || '');
  if (/ResizeObserver loop/i.test(msg)) return true;
  if (err?.name === 'AbortError' || /\babort(ed)?\b/i.test(msg)) return true;
  if (err instanceof ApiError) return true; // already handled where the call was made (status 0 = network)
  if (err?.name === 'TypeError' && /Failed to fetch|NetworkError|Load failed|network/i.test(msg)) return true;
  if (e?.type === 'error') {
    if (!err && (!msg || /^Script error\.?$/i.test(msg))) return true;
    if (e.filename && !e.filename.startsWith(window.location.origin)) return true;
  }
  return false;
}

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const path = window.location.pathname;
  if (path !== '/' && path !== '/index.html') return { docId: null, notFound: true };
  const h = hash.replace(/^#/, '');
  if (h === '' || h === '/') return { docId: null, notFound: false };
  const m = h.match(/^\/doc\/(\d+)\/?$/);
  return m ? { docId: Number(m[1]), notFound: false } : { docId: null, notFound: true };
}

const UNDO_MS = 5000;

export function go(path) {
  window.location.hash = path;
}

function Toasts({ toasts, dismiss }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span className="grow">{t.text}</span>
          {t.action && (
            <button className="toast-action" onClick={() => (dismiss(t.id), t.action.onClick())}>
              {t.action.label}
            </button>
          )}
          <button className="toast-x" onClick={() => dismiss(t.id)} aria-label="Dismiss notification">
            <Icon name="close" size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

function Login({ users, usersError, onRetryUsers, note, onLogin }) {
  return (
    <main className="login">
      <div className="login-theme">
        <ThemeSwitch />
      </div>
      <div className="login-card">
        <div className="brand brand-lg">
          <span className="logo" aria-hidden="true" /> Ajaia Docs
        </div>
        <h1 className="login-title">Sign in</h1>
        {note && (
          <p className="login-note" role="alert">
            <Icon name="clock" size={16} /> {note}
          </p>
        )}
        <p className="muted">Choose a demo account. This prototype uses mock sign-in, so there is no password.</p>
        <div className="login-users">
          {usersError && (
            <div className="login-error" role="alert">
              <span>Couldn't load the demo accounts. {usersError}</span>
              <button className="btn" onClick={onRetryUsers}>
                <Icon name="refresh" /> Try again
              </button>
            </div>
          )}
          {users.length === 0 &&
            !usersError &&
            [0, 1, 2].map((i) => <div key={i} className="skeleton login-skel" aria-hidden="true" />)}
          {users.map((u) => (
            <button key={u.email} className="login-user" onClick={() => onLogin(u.email)}>
              <Avatar name={u.name} email={u.email} size="lg" />
              <span className="grow">
                <strong>{u.name}</strong>
                <span className="muted small">{u.email}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}

function plainOwner(d) {
  if (!d.owner) return null;
  if (typeof d.owner === 'string') return { email: d.owner, name: d.ownerName || d.owner.split('@')[0] };
  return d.owner;
}

// The "..." button on a card: Delete for the owner, Remove from my list for a shared user.
function CardMenu({ d, shared, onDelete }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const menu = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, [btn, menu], close);
  useEffect(() => {
    if (!open) return undefined;
    menu.current?.querySelector('button')?.focus();
    const onKey = (e) => e.key === 'Escape' && (setOpen(false), btn.current?.focus());
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <div className="card-menu-wrap">
      <button
        ref={btn}
        type="button"
        className="icon-btn card-more"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More actions for ${d.title}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="more" size={20} weight={3} />
      </button>
      {open && (
        <div ref={menu} className="menu card-menu" role="menu" aria-label={`Actions for ${d.title}`}>
          <button
            type="button"
            role="menuitem"
            className="menu-item menu-danger"
            onClick={() => (setOpen(false), onDelete({ id: d.id, title: d.title, shared }))}
          >
            <Icon name="trash" />
            <span className="grow">{shared ? 'Remove from my list' : 'Delete'}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function DocCard({ d, shared, onDelete }) {
  const owner = plainOwner(d);
  const people = d.sharedWith || [];
  const snippet = (d.snippet || '').trim();
  return (
    <li>
      <a className={`doc-card ${shared ? 'is-shared' : ''}`} href={`#/doc/${d.id}`}>
        <span className="doc-thumb" aria-hidden="true">
          {snippet ? <span className="thumb-text">{snippet}</span> : <span className="thumb-empty">Blank document</span>}
        </span>
        <span className="doc-info">
          <span className="doc-title">{d.title}</span>
          <span className="doc-meta">
            {shared && owner ? (
              <span className="doc-owner">
                <Avatar name={owner.name} email={owner.email} size="xs" />
                <span className="ellipsis">Shared by {owner.name}</span>
              </span>
            ) : null}
            <span className="muted">Edited {timeAgo(d.updatedAt)}</span>
          </span>
          <span className="doc-tags">
            {shared ? (
              <span className="tag tag-shared">
                <Icon name="users" size={14} /> {d.role === 'view' ? 'View only' : 'Can edit'}
              </span>
            ) : people.length ? (
              <span className="tag tag-shared" title={people.map((p) => p.email).join(', ')}>
                <Icon name="users" size={14} /> Shared
                <span className="avatar-stack">
                  {people.slice(0, 3).map((p) => (
                    <Avatar key={p.email} name={p.name} email={p.email} size="xs" />
                  ))}
                  {people.length > 3 && <span className="avatar avatar-xs avatar-more">+{people.length - 3}</span>}
                </span>
              </span>
            ) : (
              <span className="tag">
                <Icon name="lock" size={14} /> Private
              </span>
            )}
          </span>
        </span>
      </a>
      <CardMenu d={d} shared={shared} onDelete={onDelete} />
    </li>
  );
}

function Section({ id, title, docs, shared, empty, loading, onDelete }) {
  return (
    <section className="doc-section" id={id} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>
        {title} {!loading && <span className="count">{docs.length}</span>}
      </h2>
      {loading ? (
        <ul className="doc-grid" aria-busy="true" aria-label="Loading documents">
          {[0, 1, 2].map((i) => (
            <li key={i}>
              <div className="doc-card skeleton-card" aria-hidden="true">
                <span className="doc-thumb skeleton" />
                <span className="doc-info">
                  <span className="skeleton skel-line" />
                  <span className="skeleton skel-line short" />
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : docs.length === 0 ? (
        <div className="empty">
          <span className="empty-art" aria-hidden="true">
            <Icon name={shared ? 'users' : 'doc'} size={28} />
          </span>
          {empty}
        </div>
      ) : (
        <ul className="doc-grid">
          {docs.map((d) => (
            <DocCard key={d.id} d={d} shared={d.isShared ?? shared} onDelete={onDelete} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ConfirmDelete({ target, onCancel, onConfirm }) {
  const ref = useRef(null);
  useEffect(() => {
    const dlg = ref.current;
    if (target && dlg && !dlg.open) dlg.showModal();
    if (!target && dlg?.open) dlg.close();
  }, [target]);
  return (
    <dialog
      ref={ref}
      className="modal modal-confirm"
      aria-labelledby="confirm-h"
      aria-describedby="confirm-p"
      onCancel={(e) => (e.preventDefault(), onCancel())}
    >
      {target && (
        <form method="dialog" className="modal-inner" onSubmit={(e) => (e.preventDefault(), onConfirm(target))}>
          <div className="modal-head">
            <div className="grow">
              <h2 id="confirm-h">{target.shared ? 'Remove from your list?' : 'Delete this document?'}</h2>
              <p id="confirm-p" className="muted">
                {target.shared
                  ? `“${target.title}” stays with its owner. To see it again, ask them to share it with you.`
                  : `“${target.title}” is deleted for you and everyone it is shared with. You can undo for a few seconds.`}
              </p>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn-danger" autoFocus>
              {target.shared ? 'Remove' : 'Delete'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

function ImportPreview({ preview, onCancel, onConfirm, busy }) {
  const ref = useRef(null);
  useEffect(() => {
    const dlg = ref.current;
    if (preview && dlg && !dlg.open) dlg.showModal();
    if (!preview && dlg?.open) dlg.close();
  }, [preview]);
  const srcDoc = preview
    ? `<!doctype html><meta charset="utf-8"><style>body{font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#37352f;margin:20px;word-wrap:break-word}h1{font-size:24px}h2{font-size:20px}h3{font-size:17px}h1,h2,h3{color:#1a1a1a;line-height:1.3}code,pre{background:#f1efec;border-radius:4px}pre{padding:10px;overflow:auto}img{max-width:100%}${document.documentElement.dataset.theme === 'dark' ? ':root{color-scheme:dark}body{background:#1f1f1d;color:#dad8d3}h1,h2,h3{color:#f2f1ee}code,pre{background:#2d2d2a}' : ''}</style>${preview.html}`
    : '';
  return (
    <dialog ref={ref} className="modal" aria-labelledby="import-h" onCancel={(e) => (e.preventDefault(), onCancel())}>
      {preview && (
        <form method="dialog" className="modal-inner" onSubmit={(e) => (e.preventDefault(), onConfirm())}>
          <div className="modal-head">
            <div className="grow">
              <h2 id="import-h">Import preview</h2>
              <p className="muted small ellipsis">
                {preview.file.name} becomes a new document titled “{preview.title}”.
              </p>
            </div>
            <button type="button" className="icon-btn" onClick={onCancel} aria-label="Close preview">
              <Icon name="close" />
            </button>
          </div>
          <iframe className="import-frame" title="Imported content preview" sandbox="" srcDoc={srcDoc} />
          <div className="modal-actions">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy} autoFocus>
              {busy ? 'Creating…' : 'Create document'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function buildPreview(file, ext) {
  const text = (await file.text()).replace(/^\uFEFF/, '');
  let html;
  if (ext === '.md') {
    const { marked } = await import('marked');
    html = marked.parse(text, { async: false });
  } else {
    html = text
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br>')}</p>`)
      .join('');
  }
  if (!html.trim()) html = '<p style="color:#787671">This file is empty.</p>';
  return { file, html, title: file.name.replace(/\.[^.]+$/, '').trim() || 'Imported document' };
}

function matches(d, q) {
  return `${d.title} ${d.snippet || ''}`.toLowerCase().includes(q);
}

const FILTERS = [
  ['all', 'All', 'My documents'],
  ['owned', 'Owned by me', 'Owned by me'],
  ['shared', 'Shared with me', 'Shared with me'],
];

// One list: my documents and the ones shared with me, newest edit first, narrowed by a filter and the search.
function DocList({ lists, loading, listError, onRetry, onCreate, onPickFile, busy, tab, setTab, onDelete }) {
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim().toLowerCase());
  const all = [...lists.owned.map((d) => ({ ...d, isShared: false })), ...lists.shared.map((d) => ({ ...d, isShared: true }))]
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  const docs = all.filter((d) => (tab === 'owned' ? !d.isShared : tab === 'shared' ? d.isShared : true) && (!q || matches(d, q)));
  const [, , heading] = FILTERS.find(([k]) => k === tab) || FILTERS[0];
  const empty = q ? (
    <>
      <strong>No matches for “{query.trim()}”</strong>
      <span className="muted">Nothing here has that in its title or opening text.</span>
    </>
  ) : tab === 'shared' ? (
    <>
      <strong>Nothing shared with you yet</strong>
      <span className="muted">Documents other people share with you appear here.</span>
    </>
  ) : (
    <>
      <strong>No documents yet</strong>
      <span className="muted">Start a blank document or import a .txt, .md or .docx file.</span>
      <button className="btn btn-primary" onClick={onCreate} disabled={busy}>
        <Icon name="plus" /> Create your first document
      </button>
    </>
  );
  return (
    <main className={`home tab-${tab}`}>
      <div className="home-head">
        <div>
          <h1 className="home-title">Documents</h1>
          <p className="muted small home-hint">Import .txt, .md or .docx files up to 1 MB as new, editable documents.</p>
        </div>
        <div className="home-actions">
          <button className="btn" onClick={onPickFile} disabled={busy}>
            <Icon name="upload" /> Import<span className="desktop-only">{' '}file</span>
          </button>
          <button className="btn btn-primary desktop-only" onClick={onCreate} disabled={busy}>
            <Icon name="plus" /> New document
          </button>
        </div>
      </div>
      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by title or text"
          aria-label="Search documents"
        />
      </div>
      <div className="roles doc-filter" role="radiogroup" aria-label="Show">
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={tab === k} className={`role-chip ${tab === k ? 'is-on' : ''}`} onClick={() => setTab(k)}>
            {label}
            {k === 'shared' && lists.shared.length > 0 ? ` (${lists.shared.length})` : ''}
          </button>
        ))}
      </div>
      {listError ? (
        <ErrorScreen kind={kindFor(listError)} error={listError} onRetry={onRetry} home={false} compact />
      ) : (
        <Section id="docs" title={heading} docs={docs} shared={tab === 'shared'} loading={loading} onDelete={onDelete} empty={empty} />
      )}
      <nav className="bottom-nav" aria-label="Documents">
        <button className={`nav-item ${tab !== 'shared' ? 'is-current' : ''}`} aria-current={tab !== 'shared' ? 'page' : undefined} onClick={() => setTab('all')}>
          <Icon name="doc" size={22} />
          <span>My docs</span>
        </button>
        <button className="nav-new" onClick={onCreate} disabled={busy} aria-label="New document">
          <Icon name="plus" size={26} weight={2.25} />
        </button>
        <button className={`nav-item ${tab === 'shared' ? 'is-current' : ''}`} aria-current={tab === 'shared' ? 'page' : undefined} onClick={() => setTab('shared')}>
          <span className="nav-icon">
            <Icon name="users" size={22} />
            {lists.shared.length > 0 && <span className="nav-badge">{lists.shared.length}</span>}
          </span>
          <span>Shared</span>
        </button>
      </nav>
    </main>
  );
}

export default function App() {
  const { docId, notFound } = useHashRoute();
  const online = useOnline();
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const [users, setUsers] = useState([]);
  const [lists, setLists] = useState({ owned: [], shared: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [tab, setTab] = useState('all');
  const [preview, setPreview] = useState(null);
  const [usersError, setUsersError] = useState('');
  const [bootError, setBootError] = useState(null);
  const [listError, setListError] = useState(null);
  const [listKey, setListKey] = useState(0);
  const [bootKey, setBootKey] = useState(0);
  const [note, setNote] = useState('');
  const [newVersion, setNewVersion] = useState(false);
  const fileRef = useRef(null);

  const toast = useCallback((text, kind = 'info', { action, ms } = {}) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, text, kind, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms ?? (kind === 'error' ? 6000 : 4000));
  }, []);

  // Delete with Undo: confirm, hide the document at once, and send the request only after UNDO_MS.
  // Undo cancels the timer. Switching account, signing out or closing the page sends pending deletes first.
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());
  const pendingDeletes = useRef(new Map()); // id -> { timer, target }
  const unhide = (id) => setHidden((h) => new Set([...h].filter((x) => x !== id)));
  const deletePath = (t) => (t.shared ? `/documents/${t.id}/shares/me` : `/documents/${t.id}`);

  const commitDelete = useCallback(
    async (target) => {
      pendingDeletes.current.delete(target.id);
      try {
        await (target.shared ? api.leaveDoc(target.id) : api.deleteDoc(target.id));
        setLists((l) => ({ owned: l.owned.filter((d) => d.id !== target.id), shared: l.shared.filter((d) => d.id !== target.id) }));
      } catch (e) {
        if (e.status === 404) return; // already gone
        unhide(target.id);
        toast(`Couldn't ${target.shared ? 'remove' : 'delete'} “${target.title}”. ${e.message}`, 'error');
      }
    },
    [toast],
  );

  function confirmDelete(target) {
    setConfirmTarget(null);
    setHidden((h) => new Set(h).add(target.id));
    if (docId === target.id) go('/');
    const timer = setTimeout(() => commitDelete(target), UNDO_MS);
    pendingDeletes.current.set(target.id, { timer, target });
    toast(target.shared ? `Removed “${target.title}” from your list` : `Deleted “${target.title}”`, 'info', {
      ms: UNDO_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          const p = pendingDeletes.current.get(target.id);
          if (!p) return;
          clearTimeout(p.timer);
          pendingDeletes.current.delete(target.id);
          unhide(target.id);
        },
      },
    });
  }

  const flushDeletes = useCallback(async () => {
    const all = [...pendingDeletes.current.values()];
    all.forEach((p) => clearTimeout(p.timer));
    await Promise.all(all.map((p) => commitDelete(p.target)));
  }, [commitDelete]);

  useEffect(() => {
    const onHide = () => {
      for (const { timer, target } of pendingDeletes.current.values()) {
        clearTimeout(timer);
        api.sendOnUnload('DELETE', deletePath(target));
      }
      pendingDeletes.current.clear();
    };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);

  useEffect(() => {
    api.demoUsers().then(
      (r) => (setUsers(r.users), setUsersError('')),
      (e) => setUsersError(e.message),
    );
    api.me().then(
      (r) => setUser(r.user),
      (e) => (e.status === 401 ? setUser(null) : setBootError(e)),
    );
  }, [bootKey]);

  useEffect(() => {
    if (!user || docId) return undefined;
    let live = true;
    api
      .listDocs()
      .then(
        (r) => live && (setLists(r), setListError(null)),
        (e) => live && e.status !== 401 && setListError(e),
      )
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [user, docId, listKey]);

  // A 401 on any call means the session cookie expired: back to sign-in, with a note saying why.
  // Uncaught errors become a toast rather than a blank screen; a failed chunk load means a new deploy.
  useEffect(() => {
    let last = 0;
    const onExpired = () => {
      setUser(null);
      setNote('Your session expired. Sign in again to continue.');
    };
    const onError = (e) => {
      const err = e?.reason ?? e?.error;
      console.error('Uncaught:', err ?? e?.message ?? e);
      if (isBenignError(e)) return;
      if (Date.now() - last < 30_000) return;
      last = Date.now();
      toast('Something went wrong. If it keeps happening, reload the page.', 'error');
    };
    const onPreload = (e) => {
      e.preventDefault();
      setNewVersion(true);
    };
    window.addEventListener('session-expired', onExpired);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onError);
    window.addEventListener('vite:preloadError', onPreload);
    return () => {
      window.removeEventListener('session-expired', onExpired);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onError);
      window.removeEventListener('vite:preloadError', onPreload);
    };
  }, [toast]);

  function retryList() {
    setLoading(true);
    setListError(null);
    setListKey((k) => k + 1);
  }

  async function login(email) {
    await flushDeletes();
    try {
      const r = await api.login(email);
      setLoading(true);
      setNote('');
      setUser(r.user);
      setTab('all');
      go('/');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function logout() {
    await flushDeletes();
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
      toast(`Couldn't create a document. ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function upload(file) {
    setBusy(true);
    try {
      const r = await api.importFile(file);
      setPreview(null);
      go(`/doc/${r.document.id}`);
    } catch (e) {
      toast(`Import failed. ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function pickFile(file) {
    const ext = file.name.toLowerCase().match(/\.[^.]+$/)?.[0];
    if (!['.txt', '.md', '.docx'].includes(ext)) return toast(`Unsupported file type. ${IMPORT_HINT}.`, 'error');
    if (file.size > MAX_IMPORT_BYTES) return toast('That file is over 1 MB. Choose a smaller file.', 'error');
    // .docx needs server-side conversion: import it straight away and the editor is the preview.
    if (ext === '.docx') return upload(file);
    try {
      setPreview(await buildPreview(file, ext));
    } catch {
      upload(file);
    }
  }

  const toastsEl = <Toasts toasts={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />;
  if (newVersion) return <StandaloneError kind="new-version" home={false} />;
  if (bootError)
    return (
      <StandaloneError
        kind={kindFor(bootError)}
        error={bootError}
        home={false}
        onRetry={() => (setBootError(null), setBootKey((k) => k + 1))}
      />
    );
  if (notFound && !user)
    return (
      <>
        <StandaloneError kind="not-found" />
        {toastsEl}
      </>
    );
  if (user === undefined)
    return (
      <div className="center muted" aria-busy="true">
        Loading…
      </div>
    );

  return (
    <>
      {user === null ? (
        <Login
          users={users}
          usersError={usersError}
          onRetryUsers={() => (setUsersError(''), setBootKey((k) => k + 1))}
          note={note}
          onLogin={login}
        />
      ) : (
        <div className={`app ${docId ? 'in-doc' : notFound ? 'in-error' : 'in-home'}`}>
          <header className="topbar">
            <a className="brand" href="#/" aria-label="Ajaia Docs home">
              <span className="logo" aria-hidden="true" /> <span className="brand-name">Ajaia Docs</span>
            </a>
            <ProfileMenu user={user} users={users} onSwitch={login} onSignOut={logout} />
          </header>
          {!online && (
            <div className="offline-banner" role="status">
              <Icon name="offline" size={16} /> You're offline. Edits are kept here and save when you reconnect.
            </div>
          )}
          {notFound ? (
            <ErrorScreen kind="not-found" />
          ) : docId ? (
            <DocPage
              key={`${docId}-${user.id}`}
              id={docId}
              user={user}
              users={users}
              toast={toast}
              onDelete={setConfirmTarget}
            />
          ) : (
            <DocList
              lists={{
                owned: lists.owned.filter((d) => !hidden.has(d.id)),
                shared: lists.shared.filter((d) => !hidden.has(d.id)),
              }}
              loading={loading}
              onDelete={setConfirmTarget}
              listError={listError}
              onRetry={retryList}
              onCreate={create}
              onPickFile={() => fileRef.current?.click()}
              busy={busy}
              tab={tab}
              setTab={setTab}
            />
          )}
          <input
            ref={fileRef}
            type="file"
            accept={IMPORT_ACCEPT}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) pickFile(f);
            }}
          />
          <ConfirmDelete target={confirmTarget} onCancel={() => setConfirmTarget(null)} onConfirm={confirmDelete} />
          <ImportPreview preview={preview} busy={busy} onCancel={() => setPreview(null)} onConfirm={() => upload(preview.file)} />
        </div>
      )}
      {toastsEl}
    </>
  );
}
