import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

export const SYNC_INTERVAL_MS = 5000;

// Near-real-time sync for one open document, without WebSockets (Vercel functions cannot hold them):
// every few seconds a presence heartbeat says "I have this open" and returns who else does plus the
// latest saved version. When someone else saved and this tab has nothing unsaved, onRemoteChange
// loads their version in place. Saves themselves carry baseVersion, so overlapping edits become a
// 409 conflict the page resolves; nothing is overwritten silently.
export function useDocSync({ id, enabled, versionRef, isBusy, onRemoteChange }) {
  const [editors, setEditors] = useState([]);
  const latest = useRef({ isBusy, onRemoteChange });
  useEffect(() => {
    latest.current = { isBusy, onRemoteChange };
  });

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;
    let timer;
    const tick = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const r = await api.heartbeat(id);
          if (stopped) return;
          setEditors(r.editors);
          if (r.version > versionRef.current && !latest.current.isBusy()) {
            const { document: doc } = await api.getDoc(id);
            if (!stopped && doc.version > versionRef.current && !latest.current.isBusy()) {
              latest.current.onRemoteChange(doc);
            }
          }
        } catch {
          /* offline or signed out: the page's own error handling covers it; try again next tick */
        }
      }
      if (!stopped) timer = setTimeout(tick, SYNC_INTERVAL_MS);
    };
    tick();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      api.leave(id).catch(() => {});
    };
  }, [id, enabled, versionRef]);

  return { editors };
}
