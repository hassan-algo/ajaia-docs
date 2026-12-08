import { Avatar, Icon, timeAgo } from './ui.jsx';

const first = (name = '') => name.trim().split(/\s+/)[0] || 'Someone';

// Who else has this document open right now: a small avatar stack plus "Bob is editing".
export function EditingNow({ editors = [] }) {
  if (!editors.length) return null;
  const names = editors.map((e) => first(e.name));
  const label =
    names.length === 1 ? `${names[0]} is editing` : names.length === 2 ? `${names[0]} and ${names[1]} are editing` : `${names[0]} and ${names.length - 1} others are editing`;
  return (
    <span className="editing-now" role="status" title={editors.map((e) => `${e.name} (${e.email})`).join(', ')}>
      <span className="avatar-stack">
        {editors.slice(0, 3).map((e) => (
          <span key={e.email} className="editing-avatar">
            <Avatar name={e.name} email={e.email} size="xs" />
          </span>
        ))}
      </span>
      <span className="editing-label">{label}</span>
    </span>
  );
}

// Someone else saved while this tab was idle and the new version was loaded in.
export function RemoteUpdateNote({ name, at, onDismiss }) {
  return (
    <div className="collab-note" role="status">
      <Icon name="refresh" size={16} />
      <span className="grow">
        Updated by <strong>{first(name)}</strong> {timeAgo(at)}
      </span>
      {onDismiss && (
        <button type="button" className="icon-btn collab-x" onClick={onDismiss} aria-label="Dismiss update note">
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  );
}

// Both people changed the document: say so plainly and offer three ways out.
export function ConflictBanner({ name, onKeepMine, onUseTheirs, onCopyMine, busy = false }) {
  return (
    <div className="conflict-banner" role="alert">
      <span className="conflict-icon" aria-hidden="true">
        <Icon name="users" size={18} />
      </span>
      <div className="grow">
        <strong>{first(name)} saved changes while you were editing.</strong>
        <span className="muted">Your latest edits are not saved yet. Choose which version to keep.</span>
      </div>
      <div className="conflict-actions">
        <button type="button" className="btn btn-primary" onClick={onKeepMine} disabled={busy}>
          Keep mine
        </button>
        <button type="button" className="btn" onClick={onUseTheirs} disabled={busy}>
          Use theirs
        </button>
        <button type="button" className="btn btn-quiet" onClick={onCopyMine} disabled={busy}>
          Copy mine to a new doc
        </button>
      </div>
    </div>
  );
}
