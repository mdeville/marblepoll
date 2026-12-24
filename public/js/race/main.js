// The race page: loads the poll and the recording of its race, and connects the player to the stage, the card and its
// buttons.
import { $, el } from '../dom.js';
import { api, pollId, adminKey as key, isTemporary, failure } from '../api.js';
import { TEAM_COLORS } from '../colors.js';
import { readRecording } from './recording.js';
import { createStage } from './stage.js';
import { Player } from './player.js';

const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const setPressed = (button, on) => button.setAttribute('aria-pressed', on ? 'true' : 'false');

const stage = createStage($('view'));
let race = null;                         // the Player, once the recording is here
const RETRY = 3000;                      // ms before a request that failed is sent again
let poll = null;
const teams = [];                        // the poll's teams that have marbles, each with its row in the card
let decided = false;                     // the winner is on screen
let overview = false;                    // camera: the whole track, not one marble
let free = false;                        // camera: moved with the keyboard, following nothing
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- the winner ---------- */
function showWinner(team, label) {
  decided = true;
  $('winnerLabel').textContent = label; $('winnerName').textContent = team.name; $('winnerDot').style.background = TEAM_COLORS[team.option];
  $('winner').hidden = false;
}
// The first marble into the bins wins for its team. When the organiser's screen gets there, the voters are told.
function firstHome(option) {
  if (decided) return;
  showWinner(poll.teams[option], 'First marble home — the winner is');
  $('status').textContent = 'Telling the voters…';
  reveal();
}
function reveal() {
  api('/' + pollId + '/reveal', { key })
    .then(() => { $('status').textContent = 'The result is now shown to the voters.'; })
    .catch(err => {
      $('status').textContent = 'The voters could not be told: ' + err.message + (isTemporary(err) ? ' Trying again…' : '');
      if (isTemporary(err)) setTimeout(reveal, RETRY);
    });
}

/* ---------- controls ---------- */
setPressed($('pause'), paused); $('pause').textContent = paused ? 'Play' : 'Pause';
$('pause').onclick = () => { paused = !paused; setPressed($('pause'), paused); $('pause').textContent = paused ? 'Play' : 'Pause'; };
$('overview').onclick = () => { free = false; overview = !overview; setPressed($('overview'), overview); stage.zoom(overview); };
$('replay').onclick = () => {
  if (!race) return;
  race.restart();
  if (!overview && !free) stage.jumpTo(race.recording.track.pen);
};
// Next steps one marble back in the running order, Previous one marble forward; the leader is the default.
function step(by) {
  if (!race) return;
  free = false;
  race.stepFollow(by);
  if (overview) { overview = false; setPressed($('overview'), false); stage.zoom(false); }
}
$('next').onclick = () => step(1);
$('prev').onclick = () => step(-1);

/* ---------- free camera (keyboard) ---------- */
// W A S D slide the view, Q and E lower and raise it, Shift goes faster. The first of these keys takes the camera
// off the marble it follows; Escape, Previous, Next or Overview hands it back. Keys are read by position
// (event.code), so they sit under the same fingers on every layout: Z Q S D on AZERTY.
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'], held = new Set();
let fast = false;                        // Shift is down
const axis = (plus, minus) => (held.has(plus) ? 1 : 0) - (held.has(minus) ? 1 : 0);
addEventListener('keydown', e => {
  fast = e.shiftKey;
  if (e.ctrlKey || e.metaKey || e.altKey) return;        // leave browser shortcuts alone
  if (e.code === 'Escape' && free) { free = false; return; }
  if (!MOVE_KEYS.includes(e.code) || !race) return;
  held.add(e.code);
  free = true;
  if (overview) { overview = false; setPressed($('overview'), false); }
});
addEventListener('keyup', e => { fast = e.shiftKey; held.delete(e.code); });
addEventListener('blur', () => { fast = false; held.clear(); });

/* ---------- the poll and its race ---------- */
const query = '?key=' + encodeURIComponent(key);
$('back').href = '/p/' + pollId + (key ? '/admin' + query : '');

// Resolves to the recording, or to nothing when there is none to show (yet).
async function load() {
  poll = await api('/' + pollId + query);
  document.title = poll.question + ' · Race';
  $('question').textContent = poll.question;
  if (poll.status === 'open') { $('status').textContent = 'The poll is still open: the race starts once the organiser ends it.'; return; }
  if (poll.status === 'closed' && !poll.isAdmin) { $('status').textContent = 'The organiser has not shown the race yet.'; return; }
  if (poll.race === 'none') { showWinner(poll.winner, 'Recorded winner'); $('status').textContent = 'There is no recording of this race: they are kept for 90 days.'; return; }
  if (poll.race !== 'ready') {
    $('status').textContent = poll.race === 'failed' ? 'The race could not be run. Trying again in a minute…' : 'Building the track and preparing the race…';
    setTimeout(start, 1500);
    return;
  }
  const res = await fetch('/api/polls/' + pollId + '/race' + query);
  if (!res.ok) throw failure('The recording of the race could not be loaded (' + res.status + ').', res.status);
  return readRecording(await res.arrayBuffer());
}
function show(recording) {
  for (const team of poll.teams.filter(t => t.marbles > 0)) {
    const dot = el('span', { className: 'dot' }), count = el('span', { className: 'num' });
    dot.style.background = TEAM_COLORS[team.option];
    const row = el('li', null, dot, el('span', { className: 'name', textContent: team.name }), count);
    $('teams').append(row);
    teams.push({ ...team, row, count });
  }
  if (poll.status === 'finished') {
    showWinner(poll.winner, 'Recorded winner');
    $('status').textContent = 'A replay of the race that decided this poll.';
  } else $('status').textContent = 'The first marble to reach the bins wins for its team.';
  $('recipe').textContent = 'Track: gate, ' + recording.recipe.join(', ') + ', peg board.';
  race = new Player(recording, { onFirstHome: firstHome });
  stage.showTrack(recording.track);
  stage.addMarbles(race.marbles);
  stage.jumpTo(overview ? stage.home : recording.track.pen); stage.zoom(overview);
}
async function start() {
  let recording;
  try { recording = await load(); }
  catch (err) {
    $('status').textContent = err.message + (isTemporary(err) ? ' Trying again…' : '');
    if (isTemporary(err)) setTimeout(start, RETRY);
    return;
  }
  if (recording) show(recording);
}
start();

/* ---------- every frame ---------- */
let frame = 0;
stage.onFrame(dt => {
  if (!race) return;
  if (!paused) race.advance(dt);
  stage.showMarbles();
  stage.setGateVisible(!race.gateOpen);
  stage.animateParts(race.time, race.bumps);
  const target = race.manual || race.leader;
  if (free) stage.move(axis('KeyD', 'KeyA'), axis('KeyE', 'KeyQ'), axis('KeyW', 'KeyS'), dt, fast);
  else stage.follow(overview ? stage.home : target ? target.p : race.recording.track.pen, dt);
  if (++frame % 30) return;
  // Twice a second or so: the line under the buttons, and each team's count.
  let text = 'Following the leader';
  if (free) text = 'Free camera · Esc to follow the race again';
  else if (race.over) text = 'The race is over · Replay shows it again';
  else if (overview) text = 'Overview';
  else if (race.manual) { const order = race.ranking(); text = 'Following ' + ordinal(order.indexOf(race.manual) + 1) + ' of ' + order.length + ' on the track'; }
  else if (!race.gateOpen) text = race.waiting ? 'Marbles dropping into the pen' : 'Gate opens in a moment';
  $('focus').textContent = text;
  $('done').textContent = race.finished;
  for (const team of teams) {
    const on = race.marbles.reduce((n, m) => n + (m.option === team.option && m.live ? 1 : 0), 0);
    team.count.textContent = on + ' / ' + team.marbles + ' on track';
    team.row.classList.toggle('out', on === 0 && !race.waiting);
  }
});

stage.start();
