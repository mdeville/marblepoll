// The server's JSON API, and what the page address says about the visitor.
export const pollId = location.pathname.split('/')[2];                             // pages live at /p/<id>[/…]
export const adminKey = new URLSearchParams(location.search).get('key') || '';     // set on the organiser's links only

// GET /api/polls<path>, or POST when a body is given. Resolves to the answer; rejects with the server's message.
export async function api(path, body) {
  const res = await fetch('/api/polls' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The server did not answer (' + res.status + ').');
  return data;
}
