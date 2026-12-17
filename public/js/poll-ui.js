// Pieces of poll display shared by the vote and organiser pages.
import { el } from './dom.js';
import { TEAM_COLORS } from './colors.js';

// One bar per option: `value(i)` sets the bar length, `text(i)` the figure on the right.
export function renderBars(list, poll, value, text) {
  const max = Math.max(1, ...poll.options.map((o, i) => value(i)));
  list.replaceChildren(...poll.options.map((name, i) => {
    const dot = el('span', { className: 'dot' }), fill = el('div', { className: 'fill' });
    dot.style.background = fill.style.background = TEAM_COLORS[i];
    fill.style.width = (100 * value(i) / max) + '%';
    return el('li', { className: 'bar' }, dot, el('span', { className: 'name', textContent: name }),
      el('span', { className: 'num', textContent: text(i) }), el('div', { className: 'track' }, fill));
  }));
}

export const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
export const votersText = n => n === 1 ? '1 person voted.' : n + ' people voted.';
export const teamText = poll => i => plural(poll.teams[i].votes, 'vote') + ' · ' + plural(poll.teams[i].marbles, 'marble');

export function showWinner(panel, poll) {
  const dot = el('span', { className: 'dot' });
  dot.style.background = TEAM_COLORS[poll.winner.option];
  panel.replaceChildren(el('p', { className: 'soft', textContent: 'First marble home — the winner is' }), el('strong', null, dot, poll.winner.name));
  panel.hidden = false;
}
