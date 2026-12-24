// The server's JSON API, and what the page address says about the visitor.
export const pollId = location.pathname.split('/')[2];                             // pages live at /p/<id>[/…]
export const adminKey = new URLSearchParams(location.search).get('key') || '';     // set on the organiser's links only

// An error that may go away by itself: no answer at all, or a server in trouble.
export const isTemporary = err => !err.status || err.status >= 500;
export const failure = (message, status) => Object.assign(new Error(message), { status });

// GET /api/polls<path>, or POST when a body is given. Resolves to the answer; rejects with the server's message.
export async function api(path, body) {
  const res = await fetch('/api/polls' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw failure(data.error || 'The server did not answer (' + res.status + ').', res.status);
  return data;
}
