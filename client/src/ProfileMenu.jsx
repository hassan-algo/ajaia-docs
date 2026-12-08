import { useCallback, useEffect, useRef, useState } from 'react';
import { Avatar, Icon, MOBILE, useEscape, useMedia } from './ui.jsx';
import ThemeSwitch from './ThemeSwitch.jsx';

// The signed-in account behind the avatar: who you are, switch demo account, sign out.
// A popover on desktop, a bottom sheet on phones. Esc closes, Tab stays inside, focus returns to the avatar.
export default function ProfileMenu({ user, users, onSwitch, onSignOut }) {
  const mobile = useMedia(MOBILE);
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const panel = useRef(null);
  const close = useCallback(() => {
    setOpen(false);
    btn.current?.focus();
  }, []);
  useEscape(open, close);

  useEffect(() => {
    if (!open) return undefined;
    panel.current?.querySelector('button')?.focus();
    const outside = (e) => {
      if (!panel.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const trap = (e) => {
    if (e.key !== 'Tab') return;
    const items = [...panel.current.querySelectorAll('button')];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
    else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
  };
  const act = (fn) => () => {
    setOpen(false);
    fn();
  };
  const others = users.filter((u) => u.email !== user.email);

  return (
    <div className="menu-wrap profile">
      <button
        ref={btn}
        type="button"
        className="profile-btn"
        data-email={user.email}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Account: ${user.name}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Avatar name={user.name} email={user.email} size="sm" />
        <span className="profile-name">{user.name}</span>
        <Icon name="down" size={16} />
      </button>
      {open && (
        <>
          {mobile && <div className="backdrop" aria-hidden="true" />}
          <div
            ref={panel}
            className={`menu profile-menu ${mobile ? 'sheet' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label="Account"
            onKeyDown={trap}
          >
            {mobile && <span className="sheet-grip" aria-hidden="true" />}
            <div className="profile-head">
              <Avatar name={user.name} email={user.email} size="lg" />
              <span className="grow">
                <strong className="ellipsis">{user.name}</strong>
                <span className="muted small ellipsis">{user.email}</span>
              </span>
            </div>
            {others.length > 0 && (
              <>
                <p className="sheet-label">Switch account</p>
                <div className="sheet-group">
                  {others.map((u) => (
                    <button key={u.email} type="button" className="menu-item" data-email={u.email} onClick={act(() => onSwitch(u.email))}>
                      <Avatar name={u.name} email={u.email} size="xs" />
                      <span className="grow ellipsis">{u.name}</span>
                      <span className="muted small profile-email">{u.email}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="sheet-label">Theme</p>
            <div className="profile-theme">
              <ThemeSwitch labels />
            </div>
            <div className="sheet-group profile-out">
              <button type="button" className="menu-item menu-danger" onClick={act(onSignOut)}>
                <Icon name="logout" />
                <span className="grow">Sign out</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
