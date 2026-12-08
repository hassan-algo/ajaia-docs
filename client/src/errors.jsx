import { Component, useEffect, useState } from 'react';
import { Icon } from './ui.jsx';

// One screen for every failure: a plain title, one line on what to do, clear actions,
// and the technical detail tucked away (with an id to quote when reporting it).
const KINDS = {
  'not-found': { icon: 'doc', title: 'Page not found', text: "This address doesn't match any page in Ajaia Docs." },
  'doc-not-found': { icon: 'doc', title: 'Document not found', text: 'It may have been deleted, or the link is wrong.' },
  'no-access': { icon: 'lock', title: "This document hasn't been shared with you", text: 'Ask its owner to share it with you, then open the link again.' },
  offline: { icon: 'offline', title: "You're offline", text: 'Check your connection, then try again. Nothing you saved is lost.' },
  server: { icon: 'alert', title: 'The server ran into a problem', text: 'This is on our side. Try again in a moment.' },
  'rate-limited': { icon: 'clock', title: 'Slow down a moment', text: 'Too many requests in a short time. Wait a few seconds, then try again.' },
  crash: { icon: 'alert', title: 'Something went wrong', text: 'This screen hit an unexpected error. Try again, or go back to your documents.' },
  'new-version': { icon: 'refresh', title: 'A new version is available', text: 'Reload to get the latest Ajaia Docs. Your saved work is safe.' },
};

export function kindFor(err) {
  if (!err) return 'crash';
  if (err.status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false)) return 'offline';
  if (err.status === 404) return 'doc-not-found';
  if (err.status === 403) return 'no-access';
  if (err.status === 429) return 'rate-limited';
  if (err.status >= 500) return 'server';
  if (isChunkError(err)) return 'new-version';
  return 'crash';
}

export function isChunkError(err) {
  return /dynamically imported module|Importing a module script failed|Failed to fetch dynamically|error loading dynamically/i.test(
    String(err?.message || err),
  );
}

export function ErrorScreen({ kind = 'crash', title, text, error, onRetry, home = true, compact = false }) {
  const k = KINDS[kind] || KINDS.crash;
  const detail = error ? [error.status ? `HTTP ${error.status}` : null, error.message, error.requestId ? `Request ID: ${error.requestId}` : null].filter(Boolean).join('\n') : '';
  return (
    <main className={`error-screen ${compact ? 'is-compact' : ''}`} role="alert" aria-live="assertive">
      <span className={`error-art error-${kind}`} aria-hidden="true">
        <Icon name={k.icon} size={28} />
      </span>
      <h1 className="error-title">{title || k.title}</h1>
      <p className="error-text">{text || k.text}</p>
      <div className="error-actions">
        {kind === 'new-version' ? (
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            <Icon name="refresh" /> Reload
          </button>
        ) : (
          onRetry && (
            <button className="btn btn-primary" onClick={onRetry}>
              <Icon name="refresh" /> Try again
            </button>
          )
        )}
        {home && (
          <a className="btn" href="#/" onClick={() => window.location.pathname !== '/' && (window.location.href = '/#/')}>
            <Icon name="back" /> Back to documents
          </a>
        )}
      </div>
      {detail && (
        <details className="error-detail">
          <summary>Technical details</summary>
          <pre>{detail}</pre>
        </details>
      )}
    </main>
  );
}

function errorId() {
  return `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error: Object.assign(error instanceof Error ? error : new Error(String(error)), { requestId: error?.requestId || errorId() }) };
  }
  componentDidCatch(error, info) {
    console.error('UI error', error, info?.componentStack);
  }
  reset = () => this.setState({ error: null });
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <ErrorScreen
        kind={isChunkError(error) ? 'new-version' : 'crash'}
        error={error}
        compact={this.props.compact}
        onRetry={this.reset}
      />
    );
  }
}

export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}
