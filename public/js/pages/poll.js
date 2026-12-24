// Voting page (/p/<id>): tick options while the poll is open, then see the teams and the winner.
import { $, el } from '../dom.js';
import { api, pollId } from '../api.js';
import { renderBars, votersText, teamText, showWinner } from '../poll-ui.js';

let voter = localStorage.getItem('marblepoll.voter');
if (!voter) {
  voter = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem('marblepoll.voter', voter);
}
let built = false, timer = 0;

function render(poll) {
  document.title = poll.question + ' · Marble poll';
  $('question').textContent = poll.question;
  const open = poll.status === 'open';
  $('voteForm').hidden = !open;
  $('closed').hidden = open;
  if (open) {
    if (!built) {          // built once, so a refresh never unticks what the voter is choosing
      built = true;
      $('choices').append(...poll.options.map((name, i) => {
        const box = el('input', { type: 'checkbox', value: i, checked: (poll.myChoices || []).includes(i) });
        box.onchange = () => { $('saved').textContent = ''; };
        return el('li', null, el('label', { className: 'choice' }, box, el('span', { textContent: name })));
      }));
      if (poll.myChoices) voted();
    }
    return;
  }
  renderBars($('teams'), poll, i => poll.teams[i].marbles, teamText(poll));
  if (poll.status === 'finished') {
    showWinner($('winner'), poll);
    $('closedTitle').textContent = 'Teams';
    $('closedText').textContent = votersText(poll.voters);
    $('replayLink').href = '/p/' + poll.id + '/race';
    $('replay').hidden = poll.race === 'none';
    clearInterval(timer);
  } else {
    $('closedText').textContent = votersText(poll.voters) + ' The organiser is about to show the race; the winner will show up here.';
  }
}
function voted() {
  $('submit').textContent = 'Change my vote';
  $('saved').textContent = 'Your vote is in. You can change it until the poll closes.';
}

async function refresh() {
  try { render(await api('/' + pollId + '?voter=' + voter)); $('fatal').textContent = ''; }
  catch (err) { if (!built && $('closed').hidden) { $('question').textContent = 'Marble poll'; $('fatal').textContent = err.message; } }
}

$('voteForm').addEventListener('submit', async e => {
  e.preventDefault();
  const choices = [...$('choices').querySelectorAll('input:checked')].map(i => +i.value);
  $('error').textContent = '';
  if (!choices.length) { $('error').textContent = 'Pick at least one option.'; return; }
  $('submit').disabled = true;
  try { render(await api('/' + pollId + '/vote', { voter, choices })); voted(); }
  catch (err) { $('error').textContent = err.message; refresh(); }
  $('submit').disabled = false;
});

refresh();
timer = setInterval(refresh, 4000);
