// Shared helpers for the setup, vote and organiser pages.
'use strict';
const TEAM_COLORS = ['#c8452f', '#1f6f8b', '#e0a526', '#3d8a55', '#6b4aa0', '#d9638a', '#2b3a55', '#e8e4da'];
const $ = id => document.getElementById(id);
const pollId = location.pathname.split('/')[2];

async function api(path, body) {
  const res = await fetch('/api/polls' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The server did not answer (' + res.status + ').');
  return data;
}

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props || {});
  node.append(...children);
  return node;
}

// One bar per option: `value(i)` sets the bar length, `text(i)` the figure on the right.
function renderBars(list, poll, value, text) {
  const max = Math.max(1, ...poll.options.map((o, i) => value(i)));
  list.replaceChildren(...poll.options.map((name, i) => {
    const dot = el('span', { className: 'dot' }), fill = el('div', { className: 'fill' });
    dot.style.background = fill.style.background = TEAM_COLORS[i];
    fill.style.width = (100 * value(i) / max) + '%';
    return el('li', { className: 'bar' }, dot, el('span', { className: 'name', textContent: name }),
      el('span', { className: 'num', textContent: text(i) }), el('div', { className: 'track' }, fill));
  }));
}

const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const votersText = n => n === 1 ? '1 person voted.' : n + ' people voted.';
const teamText = poll => i => plural(poll.teams[i].votes, 'vote') + ' · ' + plural(poll.teams[i].marbles, 'marble');

function showWinner(panel, poll) {
  const dot = el('span', { className: 'dot' });
  dot.style.background = TEAM_COLORS[poll.winner.option];
  panel.replaceChildren(el('p', { className: 'soft', textContent: 'First marble home — the winner is' }), el('strong', null, dot, poll.winner.name));
  panel.hidden = false;
}
