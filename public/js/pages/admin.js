// Organiser page (/p/<id>/admin?key=…): share the voting link, end the poll, start the race.
import { $ } from '../dom.js';
import { api, pollId, adminKey as key } from '../api.js';
import { renderBars, plural, votersText, teamText, showWinner } from '../poll-ui.js';

let timer = 0;

function render(poll) {
  document.title = poll.question + ' · Organiser';
  $('question').textContent = poll.question;
  if (!poll.isAdmin) {
    $('fatal').textContent = 'This is not the organiser link for this poll.';
    clearInterval(timer);
    return;
  }
  $('content').hidden = false;
  $('link').value = location.origin + '/p/' + poll.id;
  $('voters').textContent = votersText(poll.voters);
  const open = poll.status === 'open';
  $('share').hidden = !open;
  $('openActions').hidden = !open;
  $('raceActions').hidden = open;
  $('race').href = '/p/' + poll.id + '/race?key=' + encodeURIComponent(key);
  if (open) {
    renderBars($('bars'), poll, i => poll.counts[i], i => plural(poll.counts[i], 'vote'));
    $('help').textContent = 'Ending the poll stops the voting for good and shares ' + poll.totalMarbles + ' marbles between the options in proportion to their votes.';
    return;
  }
  $('countTitle').textContent = 'Teams';
  renderBars($('bars'), poll, i => poll.teams[i].marbles, teamText(poll));
  if (poll.status === 'finished') {
    showWinner($('winner'), poll);
    $('race').textContent = 'Watch a replay';
    $('race').classList.remove('primary');
    $('raceActions').hidden = poll.race === 'none';
    $('help').textContent = 'The result is shown to the voters' + (poll.race === 'none' ? '.' : ', who can watch the same race again for 90 days.');
    clearInterval(timer);
  } else {
    $('help').textContent = 'The race is decided when the poll ends, and plays on your screen first: share it if people want to watch. The first marble to reach the bins wins for its team, and the voting page shows the result as soon as you have seen it.';
  }
}

async function refresh() {
  try { render(await api('/' + pollId + '?key=' + encodeURIComponent(key))); }
  catch (err) { if ($('content').hidden) { $('question').textContent = 'Marble poll'; $('fatal').textContent = err.message; } }
}

$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('link').value); } catch (e) { $('link').select(); document.execCommand('copy'); }
  $('copy').textContent = 'Copied';
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500);
};
$('close').onclick = async () => {
  if (!confirm('End the poll? Nobody will be able to vote after this.')) return;
  $('error').textContent = '';
  try { render(await api('/' + pollId + '/close', { key })); }
  catch (err) { $('error').textContent = err.message; }
};

refresh();
timer = setInterval(refresh, 3000);
