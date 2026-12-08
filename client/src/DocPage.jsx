import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { api, TITLE_MAX } from './api.js';
import { Find, setFind } from './find.js';
import { Avatar, Icon, MOBILE, guardClicks, useDismiss, useEscape, useMedia } from './ui.jsx';
import { ErrorBoundary, ErrorScreen, kindFor, RETRYABLE } from './errors.jsx';
import { EditingNow, RemoteUpdateNote, ConflictBanner } from './Presence.jsx';
import { useDocSync } from './useDocSync.js';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';

// Phones: the document page is a fixed box the size of the visible viewport (--vvh, --vvt), so the header stays
// put and only the editor scrolls when the keyboard opens. Android Chrome resizes the page itself
// (interactive-widget=resizes-content in index.html); iOS Safari only shrinks the visual viewport, which this follows.
// --kb is the keyboard height for bars docked at the bottom; html.kb-open drops the home-indicator padding.
function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const root = document.documentElement;
    const on = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      root.style.setProperty('--kb', `${Math.round(inset)}px`);
      root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
      root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`);
      root.classList.toggle('kb-open', inset > 80 || window.innerHeight < window.screen.height * 0.6);
    };
    on();
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    window.addEventListener('resize', on);
    return () => {
      vv.removeEventListener('resize', on);
      vv.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      ['--kb', '--vvh', '--vvt'].forEach((k) => root.style.removeProperty(k));
      root.classList.remove('kb-open');
    };
  }, []);
}

function ToolBtn({ editor, on, active, label, title, disabled, className = '' }) {
  return (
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
}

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
  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <ToolBtn editor={editor} on={(c) => c.undo()} label={<Icon name="undo" />} title={`Undo (${MOD}+Z)`} disabled={!s.canUndo} />
      <ToolBtn editor={editor} on={(c) => c.redo()} label={<Icon name="redo" />} title={`Redo (${MOD}+Shift+Z)`} disabled={!s.canRedo} />
      <span className="sep" aria-hidden="true" />
      <ToolBtn editor={editor} on={(c) => c.setParagraph()} label="Text" title="Normal text" active={!s.h1 && !s.h2 && !s.h3} className="tool-text" />
      <ToolBtn editor={editor} on={(c) => c.toggleHeading({ level: 1 })} label="H1" title={`Heading 1 (${MOD}+Alt+1)`} active={s.h1} />
      <ToolBtn editor={editor} on={(c) => c.toggleHeading({ level: 2 })} label="H2" title={`Heading 2 (${MOD}+Alt+2)`} active={s.h2} />
      <ToolBtn editor={editor} on={(c) => c.toggleHeading({ level: 3 })} label="H3" title={`Heading 3 (${MOD}+Alt+3)`} active={s.h3} />
      <span className="sep" aria-hidden="true" />
      <ToolBtn editor={editor} on={(c) => c.toggleBold()} label={<b>B</b>} title={`Bold (${MOD}+B)`} active={s.bold} />
      <ToolBtn editor={editor} on={(c) => c.toggleItalic()} label={<i>I</i>} title={`Italic (${MOD}+I)`} active={s.italic} />
      <ToolBtn editor={editor} on={(c) => c.toggleUnderline()} label={<u>U</u>} title={`Underline (${MOD}+U)`} active={s.underline} />
      <span className="sep" aria-hidden="true" />
      <ToolBtn editor={editor} on={(c) => c.toggleBulletList()} label={<Icon name="bullets" />} title={`Bulleted list (${MOD}+Shift+8)`} active={s.bullet} />
      <ToolBtn editor={editor} on={(c) => c.toggleOrderedList()} label={<Icon name="numbers" />} title={`Numbered list (${MOD}+Shift+7)`} active={s.ordered} />
    </div>
  );
}

function FindBar({ editor, onClose }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState({ index: 0, count: 0 });
  const input = useRef(null);
  useEffect(() => {
    input.current?.focus();
    return () => {
      if (!editor.isDestroyed) setFind(editor, { query: '', index: 0 });
    };
  }, [editor]);
  useEffect(() => {
    const t = setTimeout(() => setState(setFind(editor, { query, index: 0 })), 120);
    return () => clearTimeout(t);
  }, [editor, query]);
  useEffect(() => {
    editor.view.dom.querySelector('.find-hit.is-current')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [editor, state]);
  const step = (d) => state.count && setState(setFind(editor, { index: state.index + d }));
  return (
    <div className="findbar" role="search">
      <Icon name="search" />
      <input
        ref={input}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
        placeholder="Find in document"
        aria-label="Find in document"
      />
      <span className="find-count" aria-live="polite">
        {query ? (state.count ? `${state.index + 1} of ${state.count}` : 'No matches') : ''}
      </span>
      <button type="button" className="icon-btn" onClick={() => step(-1)} disabled={!state.count} aria-label="Previous match">
        <Icon name="up" />
      </button>
      <button type="button" className="icon-btn" onClick={() => step(1)} disabled={!state.count} aria-label="Next match">
        <Icon name="down" />
      </button>
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Close find">
        <Icon name="close" />
      </button>
    </div>
  );
}

// Replace the editor's content with another version, keeping the caret near where it was.
function replaceContent(editor, html) {
  if (!editor || editor.isDestroyed) return;
  const { from, to } = editor.state.selection;
  editor.commands.setContent(html || '<p></p>', { emitUpdate: false });
  const max = Math.max(1, editor.state.doc.content.size - 1);
  editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
}

function Editor({ initialContent, editable, onChange, findOpen, setFindOpen, mobile, editorRef }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), Find],
    content: initialContent || '<p></p>',
    editable,
    immediatelyRender: true,
    editorProps: {
      attributes: { class: 'prose', 'aria-label': 'Document body' },
      // Keep the caret clear of the sticky header + toolbar (desktop) or the docked toolbar (phone).
      scrollMargin: mobile ? { top: 24, bottom: 120, left: 0, right: 0 } : { top: 200, bottom: 48, left: 0, right: 0 },
      scrollThreshold: mobile ? { top: 24, bottom: 120, left: 0, right: 0 } : { top: 200, bottom: 48, left: 0, right: 0 },
    },
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
  });
  useEffect(() => {
    editorRef.current = editor;
  }, [editor, editorRef]);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setFindOpen]);
  if (!editor) return null;
  return (
    <>
      {findOpen && <FindBar editor={editor} onClose={() => (setFindOpen(false), editable && editor.commands.focus())} />}
      {editable && !findOpen && <Toolbar editor={editor} />}
      {editable && findOpen && <div className="toolbar-spacer" />}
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
      <span className="save error" role="alert">
        Not saved.{' '}
        <button className="linklike" onClick={onRetry}>
          Try again
        </button>
      </span>
    );
  return (
    <span className="save saved" title={savedAt ? `Last saved ${new Date(savedAt).toLocaleString()}` : ''}>
      <Icon name="check" size={14} /> All changes saved
    </span>
  );
}

// A panel that is a popover/sidebar on desktop and a bottom sheet on phones.
function Sheet({ mobile, open, onClose, label, className, as = 'div', children }) {
  useEscape(open && (mobile || as !== 'aside'), onClose);
  const ref = useRef(null);
  useEffect(() => {
    if (open && mobile) ref.current?.querySelector('input, button, a, select')?.focus();
  }, [open, mobile]);
  if (!open) return null;
  const Tag = as;
  // On phones the sheet is portalled to <body>: the doc header is its own stacking context, and a sheet left inside
  // it was drawn under the docked toolbar.
  const wrap = (node) => (mobile ? createPortal(node, document.body) : node);
  return wrap(
    <>
      {mobile && (
        <div
          className="backdrop"
          aria-hidden="true"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClose();
            guardClicks();
          }}
        />
      )}
      <Tag
        ref={ref}
        className={`${className} ${mobile ? 'sheet' : ''}`}
        role={mobile ? 'dialog' : undefined}
        aria-modal={mobile ? 'true' : undefined}
        aria-label={label}
      >
        {mobile && <span className="sheet-grip" aria-hidden="true" />}
        {children}
      </Tag>
    </>,
  );
}

const DOWNLOADS = [
  ['docx', 'Word document', '.docx'],
  ['md', 'Markdown', '.md'],
  ['html', 'Web page', '.html'],
];

function DownloadMenu({ doc, mobile }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const menu = useRef(null);
  const close = useCallback(() => {
    setOpen(false);
    btn.current?.focus();
  }, []);
  useEffect(() => {
    if (!open || mobile) return undefined;
    menu.current?.querySelector('a')?.focus();
  }, [open, mobile]);
  const shut = useCallback(() => setOpen(false), []);
  const insideRefs = useMemo(() => [menu, btn], []);
  useDismiss(open && !mobile, insideRefs, shut);
  const items = DOWNLOADS;
  const onKey = (e) => {
    const links = [...menu.current.querySelectorAll('a')];
    const i = links.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      links[(i + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length].focus();
    }
  };
  return (
    <div className="menu-wrap">
      <button
        ref={btn}
        className="btn btn-quiet"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        aria-label="Download"
        title="Download"
      >
        <Icon name="download" /> <span className="btn-label">Download</span>
      </button>
      <Sheet mobile={mobile} open={open} onClose={close} label="Download as" className="menu">
        <div ref={menu} role="menu" aria-label="Download as" onKeyDown={onKey}>
          {mobile && <h3 className="sheet-title">Download “{doc.title}”</h3>}
          {items.map(([fmt, name, ext]) => (
            <a key={fmt} role="menuitem" className="menu-item" href={api.exportUrl(doc.id, fmt)} download onClick={() => setOpen(false)}>
              <Icon name="doc" />
              <span className="grow">{name}</span>
              <span className="muted small">{ext}</span>
            </a>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

function MoreSheet({ doc, isOwner, onFind, onShare, onDelete }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const close = useCallback(() => {
    setOpen(false);
    btn.current?.focus();
  }, []);
  const act = (fn) => () => {
    setOpen(false);
    fn();
  };
  return (
    <>
      <button
        ref={btn}
        className="icon-btn more-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Document actions"
        onClick={() => setOpen(true)}
      >
        <Icon name="more" size={22} weight={3} />
      </button>
      <Sheet mobile open={open} onClose={close} label="Document actions" className="menu">
        <h3 className="sheet-title">{doc.title}</h3>
        <div className="sheet-group">
          {isOwner && (
            <button type="button" className="menu-item" onClick={act(onShare)}>
              <Icon name="share" />
              <span className="grow">Share</span>
              <span className="muted small">{doc.shares?.length ? `${doc.shares.length} with access` : 'Only you'}</span>
            </button>
          )}
          <button type="button" className="menu-item" onClick={act(onFind)}>
            <Icon name="search" />
            <span className="grow">Find in document</span>
          </button>
        </div>
        <p className="sheet-label">Download as</p>
        <div className="sheet-group">
          {DOWNLOADS.map(([fmt, name, ext]) => (
            <a key={fmt} className="menu-item" href={api.exportUrl(doc.id, fmt)} download onClick={() => setOpen(false)}>
              <Icon name="download" />
              <span className="grow">{name}</span>
              <span className="muted small">{ext}</span>
            </a>
          ))}
        </div>
        <div className="sheet-group">
          <button type="button" className="menu-item menu-danger" onClick={act(onDelete)}>
            <Icon name="trash" />
            <span className="grow">{isOwner ? 'Delete document' : 'Remove from my list'}</span>
          </button>
        </div>
      </Sheet>
    </>
  );
}

function SharePanel({ doc, users, user, toast, onShares, onClose }) {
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
    const before = shares;
    onShares(shares.filter((x) => x.user_id !== s.user_id)); // optimistic
    try {
      const r = await api.unshare(doc.id, s.user_id);
      onShares(r.shares);
      toast(`${s.name || s.email} no longer has access`);
    } catch (err) {
      onShares(before);
      toast(`Couldn't remove access. ${err.message}`, 'error');
    }
  }
  const suggestions = users.filter((u) => u.email !== user.email && !shares.some((s) => s.email === u.email));
  return (
    <>
      <div className="share-head">
        <h3>Share “{doc.title}”</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close sharing">
          <Icon name="close" />
        </button>
      </div>
      <form onSubmit={submit} className="share-form">
        <input
          type="email"
          list="share-users"
          placeholder="Email, e.g. bob@demo.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="Email to share with"
          autoComplete="off"
          autoCapitalize="none"
          required
        />
        <datalist id="share-users">
          {suggestions.map((u) => (
            <option key={u.email} value={u.email}>
              {u.name}
            </option>
          ))}
        </datalist>
        <div className="roles" role="radiogroup" aria-label="Access level">
          {[
            ['edit', 'Can edit'],
            ['view', 'View only'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={role === value}
              className={`role-chip ${role === value ? 'is-on' : ''}`}
              onClick={() => setRole(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="btn btn-primary" disabled={busy || !email.trim()}>
          {busy ? 'Adding…' : 'Add person'}
        </button>
      </form>
      {suggestions.length > 0 && (
        <div className="suggest" aria-label="Suggested people">
          {suggestions.map((u) => (
            <button key={u.email} type="button" className="chip" onClick={() => setEmail(u.email)}>
              <Avatar name={u.name} email={u.email} size="xs" /> {u.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}
      <h4 className="share-sub">People with access</h4>
      <ul className="share-list">
        <li>
          <Avatar name={user.name} email={user.email} size="sm" />
          <span className="grow">
            <span className="share-name">{user.name} (you)</span>
            <span className="muted small ellipsis">{user.email}</span>
          </span>
          <span className="muted small">Owner</span>
        </li>
        {shares.map((s) => (
          <li key={s.user_id}>
            <Avatar name={s.name} email={s.email} size="sm" />
            <span className="grow">
              <span className="share-name">{s.name}</span>
              <span className="muted small ellipsis">{s.email}</span>
            </span>
            <span className="muted small">{s.role === 'edit' ? 'Can edit' : 'View only'}</span>
            <button className="btn btn-ghost small" onClick={() => remove(s)} aria-label={`Remove ${s.email}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {shares.length === 0 && <p className="muted small share-note">Only you can open this document.</p>}
    </>
  );
}

export default function DocPage({ id, user, users, toast, onDelete }) {
  const mobile = useMedia(MOBILE);
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState(null);
  const [title, setTitle] = useState('');
  const [titleError, setTitleError] = useState('');
  const [status, setStatus] = useState('saved');
  const [savedAt, setSavedAt] = useState(null);
  const [showShare, setShowShare] = useState(() => window.innerWidth > 1100);
  const [findOpen, setFindOpen] = useState(false);
  const pending = useRef({});
  const timer = useRef(null);
  const inFlight = useRef(false);
  const [loadKey, setLoadKey] = useState(0);
  const editorRef = useRef(null);
  const versionRef = useRef(0); // the saved version this tab's content is based on
  const [conflict, setConflict] = useState(null); // latest saved version from a 409
  const conflictRef = useRef(null);
  const [remoteNote, setRemoteNote] = useState(null); // { name, at } after loading someone else's save
  const [resolving, setResolving] = useState(false);
  useKeyboardInset();

  useEffect(() => {
    let live = true;
    api.getDoc(id).then(
      (r) => {
        if (!live) return;
        setDoc(r.document);
        versionRef.current = r.document.version;
        setTitle(r.document.title);
        setSavedAt(r.document.updatedAt);
        setError(null);
      },
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [id, loadKey]);

  const flush = useCallback(() => {
    const run = async () => {
      clearTimeout(timer.current);
      if (inFlight.current) {
        timer.current = setTimeout(run, 300);
        return;
      }
      const patch = pending.current;
      if (!Object.keys(patch).length || conflictRef.current) return;
      pending.current = {};
      inFlight.current = true;
      setStatus('saving');
      try {
        const r = await api.updateDoc(id, { ...patch, baseVersion: versionRef.current });
        versionRef.current = r.version;
        setSavedAt(r.updatedAt);
        setStatus(Object.keys(pending.current).length ? 'dirty' : 'saved');
      } catch (e) {
        pending.current = { ...patch, ...pending.current };
        if (e.status === 409 && e.data?.latest) {
          // Someone saved first. Keep my edits in pending and let me choose; never overwrite silently.
          conflictRef.current = e.data.latest;
          setConflict(e.data.latest);
          setStatus('dirty');
          return;
        }
        setStatus('error');
        if (e.status !== 401) toast(`Changes not saved. ${e.message}`, 'error');
      } finally {
        inFlight.current = false;
      }
    };
    return run();
  }, [id, toast]);

  const queue = useCallback(
    (patch) => {
      pending.current = { ...pending.current, ...patch };
      setStatus('dirty');
      clearTimeout(timer.current);
      if (!conflictRef.current) timer.current = setTimeout(flush, 700);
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
    window.addEventListener('online', flush);
    return () => {
      window.removeEventListener('online', flush);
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

  const closeShare = useCallback(() => setShowShare(false), []);

  // Someone else saved and this tab has nothing unsaved: show their version in place.
  const onRemoteChange = useCallback((latest) => {
    versionRef.current = latest.version;
    replaceContent(editorRef.current, latest.content);
    setTitle(latest.title);
    setSavedAt(latest.updatedAt);
    setDoc((d) => (d ? { ...d, title: latest.title, content: latest.content, version: latest.version } : d));
    if (latest.updatedBy) setRemoteNote({ name: latest.updatedBy.name, at: latest.updatedAt });
  }, []);
  const isBusy = useCallback(
    () => inFlight.current || conflictRef.current !== null || Object.keys(pending.current).length > 0,
    [],
  );
  const { editors } = useDocSync({ id, enabled: !!doc, versionRef, isBusy, onRemoteChange });

  const clearConflict = () => {
    conflictRef.current = null;
    setConflict(null);
  };
  // Keep mine: save my version on top of theirs (a new save based on their version).
  function keepMine() {
    versionRef.current = conflict.version;
    pending.current = { ...pending.current, content: editorRef.current?.getHTML() ?? pending.current.content };
    clearConflict();
    flush();
  }
  // Use theirs: drop my unsaved edits and load their version.
  function takeTheirs() {
    pending.current = {};
    clearConflict();
    onRemoteChange(conflict);
    setRemoteNote(null);
    setStatus('saved');
  }
  // Copy mine to a new doc: keep my text as a new document I own, and take theirs here.
  async function copyMine() {
    setResolving(true);
    try {
      const mine = editorRef.current?.getHTML() ?? '';
      const copyTitle = `${(title.trim() || 'Untitled').slice(0, 100)} (my copy)`;
      const r = await api.createDoc(copyTitle, mine);
      takeTheirs();
      toast(`Saved your version as “${copyTitle}”`);
      window.location.hash = `/doc/${r.document.id}`;
    } catch (e) {
      toast(`Couldn't copy. ${e.message}`, 'error');
    } finally {
      setResolving(false);
    }
  }

  if (error) {
    const kind = kindFor(error);
    const retry = () => (setError(null), setLoadKey((k) => k + 1));
    return <ErrorScreen kind={kind} error={error} onRetry={RETRYABLE.includes(kind) ? retry : undefined} />;
  }
  if (!doc)
    return (
      <main className="docpage" aria-busy="true">
        <div className="docbar">
          <span className="skeleton skel-line" style={{ width: 220 }} />
        </div>
        <div className="page page-skel" aria-label="Loading document">
          <span className="skeleton skel-line" style={{ width: '60%', height: 28 }} />
          <span className="skeleton skel-line" />
          <span className="skeleton skel-line" />
          <span className="skeleton skel-line short" />
        </div>
      </main>
    );

  const isOwner = doc.role === 'owner';
  const editable = doc.role !== 'view';

  // App asks to confirm, goes back to the list and offers Undo; unsaved edits still flush on unmount.
  function remove() {
    onDelete({ id: doc.id, title: title.trim() || doc.title, shared: !isOwner });
  }

  return (
    <main className={`docpage ${editable ? 'is-editable' : 'is-readonly'} ${findOpen ? 'find-open' : ''}`}>
      <div className="docbar">
        <a className="icon-btn" href="#/" aria-label="Back to documents" title="Back to documents">
          <Icon name="back" size={20} />
        </a>
        <div className="title-wrap">
          <input
            className={`title-input ${titleError ? 'invalid' : ''}`}
            value={title}
            maxLength={TITLE_MAX}
            readOnly={!editable}
            aria-label="Document title"
            aria-invalid={titleError ? 'true' : undefined}
            onChange={(e) => {
              const v = e.target.value;
              setTitle(v);
              if (!v.trim()) return setTitleError('Add a title');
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
            <EditingNow editors={editors} />
            {!isOwner && (
              <span className="shared-note">
                <Icon name="users" size={14} /> Shared with you by {doc.owner.email} ({doc.role === 'edit' ? 'can edit' : 'view only'})
              </span>
            )}
          </div>
        </div>
        {mobile ? (
          <MoreSheet
            doc={{ ...doc, title }}
            isOwner={isOwner}
            onFind={() => setFindOpen(true)}
            onShare={() => setShowShare(true)}
            onDelete={remove}
          />
        ) : (
        <div className="docbar-actions">
          <button
            className="btn btn-quiet"
            onClick={() => setFindOpen((v) => !v)}
            aria-pressed={findOpen}
            aria-label="Find in document"
            title={`Find (${MOD}+F)`}
          >
            <Icon name="search" />
          </button>
          <DownloadMenu doc={{ ...doc, title }} mobile={mobile} />
          <button
            className="btn btn-quiet btn-danger-quiet"
            onClick={remove}
            aria-label={isOwner ? 'Delete document' : 'Remove from my list'}
            title={isOwner ? 'Delete document' : 'Remove from my list'}
          >
            <Icon name="trash" />
          </button>
          {isOwner && (
            <button className="btn btn-primary share-btn" onClick={() => setShowShare((v) => !v)} aria-expanded={showShare}>
              <Icon name="share" /> Share{doc.shares?.length ? <span className="pill">{doc.shares.length}</span> : null}
            </button>
          )}
        </div>
        )}
      </div>
      <div className={`doc-layout ${isOwner && showShare && !mobile ? 'with-share' : ''}`}>
        <div className="editor-col">
          {conflict && (
            <ConflictBanner
              name={conflict.updatedBy?.name}
              onKeepMine={keepMine}
              onUseTheirs={takeTheirs}
              onCopyMine={copyMine}
              busy={resolving}
            />
          )}
          {!conflict && remoteNote && (
            <RemoteUpdateNote name={remoteNote.name} at={remoteNote.at} onDismiss={() => setRemoteNote(null)} />
          )}
          <ErrorBoundary compact>
          <Editor
            initialContent={doc.content}
            editable={editable}
            onChange={(html) => queue({ content: html })}
            findOpen={findOpen}
            setFindOpen={setFindOpen}
            mobile={mobile}
            editorRef={editorRef}
          />
          </ErrorBoundary>
        </div>
        {isOwner && (
          <Sheet as="aside" mobile={mobile} open={showShare} onClose={closeShare} label="Share" className="share">
            <SharePanel
              doc={{ ...doc, title }}
              users={users}
              user={user}
              toast={toast}
              onClose={closeShare}
              onShares={(shares) => setDoc((d) => ({ ...d, shares }))}
            />
          </Sheet>
        )}
      </div>
    </main>
  );
}
