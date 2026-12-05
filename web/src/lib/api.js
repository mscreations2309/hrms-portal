// Thin fetch wrapper: JSON in/out, friendly errors, session handling.
export class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

let onUnauthorized = () => {};
let onMustChangePassword = () => {};
export function setAuthHandlers(h) {
  onUnauthorized = h.onUnauthorized || onUnauthorized;
  onMustChangePassword = h.onMustChangePassword || onMustChangePassword;
}

async function request(method, url, body, { raw = false, silent401 = false } = {}) {
  const headers = { 'X-HRMS': '1' };
  let payload;
  if (body instanceof Blob || body instanceof ArrayBuffer) {
    headers['Content-Type'] = 'application/octet-stream';
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch('/api' + url, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your internet connection and try again.');
  }
  if (raw && res.ok) return res;
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = data?.error || `Request failed (${res.status})`;
    if (res.status === 401 && !silent401) onUnauthorized();
    if (res.status === 403 && data?.code === 'MUST_CHANGE_PASSWORD') onMustChangePassword();
    throw new ApiError(res.status, message, data);
  }
  return data;
}

export const api = {
  get: (url, opts) => request('GET', url, undefined, opts),
  post: (url, body, opts) => request('POST', url, body ?? {}, opts),
  put: (url, body, opts) => request('PUT', url, body ?? {}, opts),
  del: (url, opts) => request('DELETE', url, undefined, opts),
};

/** Download a file from an API GET endpoint (keeps auth cookie, shows server errors). */
export async function download(url, fallbackName) {
  const res = await request('GET', url, undefined, { raw: true });
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const name = /filename="([^"]+)"/.exec(cd)?.[1] || fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
