export class ApiError extends Error {
  constructor(status, message, requestId, data) {
    super(message);
    this.status = status;
    this.requestId = requestId;
    this.data = data; // full error body, e.g. { latest } on a 409 conflict
  }
}

const QUIET_401 = ['/me', '/login', '/logout', '/demo-users'];

async function request(method, path, body) {
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body && !isForm ? { 'content-type': 'application/json' } : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError(0, navigator.onLine === false ? "You're offline." : "Couldn't reach the server. Check your connection.");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    const requestId = data?.requestId || res.headers.get('x-request-id') || undefined;
    if (res.status === 401 && !QUIET_401.includes(path)) window.dispatchEvent(new Event('session-expired'));
    const fallback = res.status === 429 ? 'Too many requests. Wait a moment, then try again.' : `Request failed (${res.status})`;
    throw new ApiError(res.status, data?.error || fallback, requestId, data);
  }
  return data;
}

export const api = {
  demoUsers: () => request('GET', '/demo-users'),
  me: () => request('GET', '/me'),
  login: (email) => request('POST', '/login', { email }),
  logout: () => request('POST', '/logout'),
  listDocs: (q) => request('GET', q ? `/documents?q=${encodeURIComponent(q)}` : '/documents'),
  createDoc: (title, content) => request('POST', '/documents', { ...(title ? { title } : {}), ...(content ? { content } : {}) }),
  getDoc: (id) => request('GET', `/documents/${id}`),
  updateDoc: (id, patch) => request('PATCH', `/documents/${id}`, patch),
  heartbeat: (id) => request('POST', `/documents/${id}/presence`),
  leave: (id) => request('DELETE', `/documents/${id}/presence`),
  deleteDoc: (id) => request('DELETE', `/documents/${id}`),
  leaveDoc: (id) => request('DELETE', `/documents/${id}/shares/me`), // shared user: remove from my list
  // Page is closing: send a pending delete anyway (keepalive outlives the page). Best effort.
  sendOnUnload: (method, path) => fetch(`/api${path}`, { method, credentials: 'same-origin', keepalive: true }).catch(() => {}),
  share: (id, email, role) => request('POST', `/documents/${id}/shares`, { email, role }),
  unshare: (id, userId) => request('DELETE', `/documents/${id}/shares/${userId}`),
  exportUrl: (id, format) => `/api/documents/${id}/export?format=${encodeURIComponent(format)}`,
  importFile: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('POST', '/import', form);
  },
};

export const IMPORT_ACCEPT = '.txt,.md,.docx';
export const IMPORT_HINT = 'Supported: .txt, .md, .docx (max 1 MB)';
export const MAX_IMPORT_BYTES = 1024 * 1024;
export const TITLE_MAX = 120;
