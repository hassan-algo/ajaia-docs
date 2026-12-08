import { useState } from 'react';
import { Icon } from './ui.jsx';

const OPTIONS = [
  ['light', 'sun', 'Light'],
  ['dark', 'moon', 'Dark'],
  ['system', 'monitor', 'System'],
];

function current() {
  return document.documentElement.dataset.themePref || 'system';
}

// Light / Dark / System. The choice is saved in localStorage and applied by public/theme-init.js.
export default function ThemeSwitch({ labels = false }) {
  const [pref, setPref] = useState(current);
  const choose = (p) => {
    try {
      if (p === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', p);
    } catch {
      /* private mode: applies for this page only */
    }
    window.__applyTheme?.();
    setPref(current());
  };
  return (
    <div className={`theme-switch ${labels ? 'with-labels' : ''}`} role="group" aria-label="Theme">
      {OPTIONS.map(([value, icon, label]) => (
        <button
          key={value}
          type="button"
          className="theme-opt"
          aria-pressed={pref === value}
          aria-label={`${label} theme`}
          title={`${label} theme`}
          onClick={() => choose(value)}
        >
          <Icon name={icon} size={18} />
          {labels && <span>{label}</span>}
        </button>
      ))}
    </div>
  );
}
