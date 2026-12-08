import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { api, TITLE_MAX } from './api.js';

const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';

function Toolbar({ editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const B = ({ on, active, label, title, disabled, className = '' }) => (
    <button
      type="button"
      className={`tool ${active ? 'is-active' : ''} ${className}`}
      aria-pressed={active ?? undefined}
      aria-label={title}
      title={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => on(editor.chain().focus()).run()}
    >
      {label}
    </button>
  );
  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <B on={(c) => c.undo()} label="↶" title={`Undo (${MOD}+Z)`} disabled={!s.canUndo} />
      <B on={(c) => c.redo()} label="↷" title={`Redo (${MOD}+Shift+Z)`} disabled={!s.canRedo} />
      <span className="sep" />
      <B on={(c) => c.setParagraph()} label="Normal" title="Normal text" active={!s.h1 && !s.h2 && !s.h3} className="tool-text" />
      <B on={(c) => c.toggleHeading({ level: 1 })} label="H1" title={`Heading 1 (${MOD}+Alt+1)`} active={s.h1} />
      <B on={(c) => c.toggleHeading({ level: 2 })} label="H2" title={`Heading 2 (${MOD}+Alt+2)`} active={s.h2} />
      <B on={(c) => c.toggleHeading({ level: 3 })} label="H3" title={`Heading 3 (${MOD}+Alt+3)`} active={s.h3} />
      <span className="sep" />
      <B on={(c) => c.toggleBold()} label={<b>B</b>} title={`Bold (${MOD}+B)`} active={s.bold} />
      <B on={(c) => c.toggleItalic()} label={<i>I</i>} title={`Italic (${MOD}+I)`} active={s.italic} />
      <B on={(c) => c.toggleUnderline()} label={<u>U</u>} title={`Underline (${MOD}+U)`} active={s.underline} />
      <span className="sep" />
      <B on={(c) => c.toggleBulletList()} label="• List" title={`Bulleted list (${MOD}+Shift+8)`} active={s.bullet} className="tool-text" />
      <B on={(c) => c.toggleOrderedList()} label="1. List" title={`Numbered list (${MOD}+Shift+7)`} active={s.ordered} className="tool-text" />
    </div>
  );
}

function Editor({ initialContent, editable, onChange }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } })],
    content: initialContent || '<p></p>',
    editable,
    immediatelyRender: true,
    editorProps: { attributes: { class: 'prose', 'aria-label': 'Document body' } },
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
  });
  if (!editor) return null;
  return (
    <>
      {editable && <Toolbar editor={editor} />}
      <div className="page" onClick={() => editable && !editor.isFocused && editor.commands.focus()}>
        <EditorContent editor={editor} />
      </div>
    </>
  );
}

function SaveStatus({ status, savedAt, onRetry }) {
  if (status === 'saving') return <span className="save saving">Saving…</span>;
  if (status === 'dirty') return <span className="save dirty">Unsaved changes</span>;
  if (status === 'error')
    return (
      <span className="save error">
        Not saved. <button className="linklike" onClick={onRetry}>Retry</button>
      </span>
    );
  return (
    <span className="save saved" title={savedAt ? new Date(savedAt).toLocaleString() : ''}>
      ✓ All changes saved
    </span>
  );
}

function SharePanel({ doc, users, user, toast, onShares }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('edit');
  const [busy, setBusy] = useState(false);
  const shares = doc.shares || [];
  async function submit(e) {
    e.preventDefault();
    const target = email.trim().toLowerCase();
    if (!target) return;
    setBusy(true);
    try {
      const r = await api.share(doc.id, target, role);
      onShares(r.shares);
      setEmail('');
      toast(`Shared with ${target} (${role === 'edit' ? 'can edit' : 'view only'})`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }
  async function remove(s) {
    try {
      const r = await api.unshare(doc.id, s.user_id);
      onShares(r.shares);
      toast(`Removed access for ${s.email}`);
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  const suggestions = users.filter((u) => u.email !== user.email && !shares.some((s) => s.email === u.email));
  return (
    <aside className="share">
      <h3>Share</h3>
      <form onSubmit={submit} className="share-form">
        <input
          type="email"
          list="share-users"
          placeholder="name@demo.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="Email to share with"
          required
        />
        <datalist id="share-users">
          {suggestions.map((u) => (
            <option key={u.email} value={u.email}>
              {u.name}
            </option>
          ))}
        </datalist>
        <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access level">
          <option value="edit">Can edit</option>
          <option value="view">View only</option>
        </select>
        <button className="btn btn-primary" disabled={busy || !email.trim()}>
          Add person
        </button>
      </form>
      <ul className="share-list">
        <li>
          <span className="avatar sm">{user.name[0]}</span>
          <span className="grow">
            {user.email} <span className="muted small">(you)</span>
          </span>
          <span className="muted small">Owner</span>
        </li>
        {shares.map((s) => (
          <li key={s.user_id}>
            <span className="avatar sm">{s.name[0]}</span>
            <span className="grow">{s.email}</span>
            <span className="muted small">{s.role === 'edit' ? 'Can edit' : 'View only'}</span>
            <button className="btn btn-ghost small" onClick={() => remove(s)} aria-label={`Remove ${s.email}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {shares.length === 0 && <p className="muted small">Only you can open this document.</p>}
    </aside>
  );
}

export default function DocPage({ id, user, users, toast }) {
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState(null);
  const [title, setTitle] = useState('');
  const [titleError, setTitleError] = useState('');
  const [status, setStatus] = useState('saved');
  const [savedAt, setSavedAt] = useState(null);
  const [showShare, setShowShare] = useState(() => window.innerWidth > 900);
  const pending = useRef({});
  const timer = useRef(null);
  const inFlight = useRef(false);

  useEffect(() => {
    api
      .getDoc(id)
      .then((r) => {
        setDoc(r.document);
        setTitle(r.document.title);
        setSavedAt(r.document.updatedAt);
      })
      .catch(setError);
  }, [id]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current) {
      timer.current = setTimeout(flush, 300);
      return;
    }
    const patch = pending.current;
    if (!Object.keys(patch).length) return;
    pending.current = {};
    inFlight.current = true;
    setStatus('saving');
    try {
      const r = await api.updateDoc(id, patch);
      setSavedAt(r.updatedAt);
      setStatus(Object.keys(pending.current).length ? 'dirty' : 'saved');
    } catch (e) {
      pending.current = { ...patch, ...pending.current };
      setStatus('error');
      toast(e.message, 'error');
    } finally {
      inFlight.current = false;
    }
  }, [id, toast]);

  const queue = useCallback(
    (patch) => {
      pending.current = { ...pending.current, ...patch };
      setStatus('dirty');
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 700);
    },
    [flush],
  );

  // Save on Cmd/Ctrl+S, flush on leave, warn on unload with unsaved work.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flush();
      }
    };
    const onUnload = (e) => {
      if (Object.keys(pending.current).length) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onUnload);
      flush();
    };
  }, [flush]);

  useEffect(() => {
    document.title = title ? `${title} - Ajaia Docs` : 'Ajaia Docs';
    return () => {
      document.title = 'Ajaia Docs';
    };
  }, [title]);

  if (error) {
    const msg =
      error.status === 403
        ? "You don't have access to this document. Ask its owner to share it with you."
        : error.status === 404
          ? 'This document does not exist (it may have been deleted).'
          : error.message;
    return (
      <main className="center-panel">
        <h2>{error.status === 403 ? 'Access denied' : error.status === 404 ? 'Not found' : 'Something went wrong'}</h2>
        <p className="muted">{msg}</p>
        <a className="btn" href="#/">
          ← Back to documents
        </a>
      </main>
    );
  }
  if (!doc) return <div className="center muted">Loading document…</div>;

  const isOwner = doc.role === 'owner';
  const editable = doc.role !== 'view';

  async function remove() {
    if (!window.confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
    try {
      await api.deleteDoc(doc.id);
      pending.current = {};
      toast('Document deleted');
      window.location.hash = '/';
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  return (
    <main className="docpage">
      <div className="docbar">
        <a className="btn btn-ghost" href="#/" aria-label="Back to documents">
          ←
        </a>
        <div className="title-wrap">
          <input
            className={`title-input ${titleError ? 'invalid' : ''}`}
            value={title}
            maxLength={TITLE_MAX}
            readOnly={!editable}
            aria-label="Document title"
            onChange={(e) => {
              const v = e.target.value;
              setTitle(v);
              if (!v.trim()) return setTitleError('Title cannot be empty');
              setTitleError('');
              queue({ title: v.trim() });
            }}
            onBlur={() => {
              if (!title.trim()) {
                setTitle(doc.title);
                setTitleError('');
              } else flush();
            }}
          />
          <div className="meta">
            {titleError ? (
              <span className="save error">{titleError}</span>
            ) : editable ? (
              <SaveStatus status={status} savedAt={savedAt} onRetry={flush} />
            ) : (
              <span className="save">View only</span>
            )}
            {!isOwner && (
              <span className="muted small">
                · Shared with you by {doc.owner.email} ({doc.role === 'edit' ? 'can edit' : 'view only'})
              </span>
            )}
          </div>
        </div>
        {isOwner && (
          <div className="docbar-actions">
            <button className="btn btn-primary" onClick={() => setShowShare((v) => !v)}>
              Share{doc.shares?.length ? ` · ${doc.shares.length}` : ''}
            </button>
            <button className="btn btn-ghost" onClick={remove} title="Delete document">
              Delete
            </button>
          </div>
        )}
      </div>
      <div className={`doc-layout ${isOwner && showShare ? 'with-share' : ''}`}>
        <div className="editor-col">
          <Editor initialContent={doc.content} editable={editable} onChange={(html) => queue({ content: html })} />
        </div>
        {isOwner && showShare && (
          <SharePanel doc={doc} users={users} user={user} toast={toast} onShares={(shares) => setDoc((d) => ({ ...d, shares }))} />
        )}
      </div>
    </main>
  );
}
