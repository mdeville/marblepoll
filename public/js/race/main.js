// The race page: loads the poll, builds its track, and connects the race to the stage, the card and its buttons.
import { $, el } from '../dom.js';
import { api, pollId, adminKey as key } from '../api.js';
import { TEAM_COLORS } from '../colors.js';
import { LABEL } from './track/modules.js';
import { generate } from './generate.js';
import { createStage } from './stage.js';
import { Race } from './race.js';

const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const setPressed = (button, on) => button.setAttribute('aria-pressed', on ? 'true' : 'false');

const stage = createStage($('view'));
const race = new Race(stage, {
  onProgress(round, finished) { $('round').textContent = round; $('done').textContent = finished; },
  onFirstHome: firstHome
});
let poll = null, teams = [];             // teams: the poll's teams that have marbles, each with its row in the card
let decided = false;                     // a winner is on screen (this race's, or the recorded one)
let overview = false;                    // camera: the whole track, not one marble
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- the winner ---------- */
function showWinner(team, label) {
  decided = true;
  $('winnerLabel').textContent = label; $('winnerName').textContent = team.name; $('winnerDot').style.background = TEAM_COLORS[team.option];
  $('winner').hidden = false;
}
// The first marble into the bins wins for its team. The organiser's race records it; any other run is a replay.
function firstHome(team) {
  if (decided) return;
  showWinner(team, 'First marble home — the winner is');
  if (!poll.isAdmin) return;
  $('status').textContent = 'Saving the result…';
  api('/' + pollId + '/winner', { key, option: team.option })
    .then(() => { $('status').textContent = 'Result recorded and shown to the voters.'; })
    .catch(err => { $('status').textContent = 'The result was not saved: ' + err.message; });
}

/* ---------- building a track ---------- */
function build(seed) {
  $('recipe').textContent = 'Building track…';
  setTimeout(() => {                     // let the message paint first: generating takes a moment
    const made = generate(seed);
    if (!made) { $('recipe').textContent = 'No working track could be built for this poll.'; return; }
    race.load(made);
    $('recipe').textContent = 'Track: gate, ' + made.track.feats.map(f => LABEL[f]).join(', ') + ', peg board.';
    stage.jumpTo(overview ? stage.home : made.track.pen.p); stage.zoom(overview);
  }, 30);
}

/* ---------- controls ---------- */
setPressed($('pause'), paused); $('pause').textContent = paused ? 'Play' : 'Pause';
$('pause').onclick = () => { paused = !paused; setPressed($('pause'), paused); $('pause').textContent = paused ? 'Play' : 'Pause'; };
$('overview').onclick = () => { overview = !overview; setPressed($('overview'), overview); stage.zoom(overview); };
// Next steps one marble back in the running order, Previous one marble forward; the leader is the default.
function step(by) {
  if (!race.track) return;
  race.stepFollow(by);
  if (overview) { overview = false; setPressed($('overview'), false); stage.zoom(false); }
}
$('next').onclick = () => step(1);
$('prev').onclick = () => step(-1);

/* ---------- the poll: one team of marbles per option, sized by its votes ---------- */
$('back').href = '/p/' + pollId + (key ? '/admin?key=' + encodeURIComponent(key) : '');
api('/' + pollId + '?key=' + encodeURIComponent(key)).then(loaded => {
  poll = loaded;
  document.title = poll.question + ' · Race';
  $('question').textContent = poll.question;
  if (poll.status === 'open') { $('status').textContent = 'The poll is still open: the race starts once the organiser ends it.'; return; }
  if (poll.status === 'closed' && !poll.isAdmin) { $('status').textContent = 'The organiser has not run the race yet.'; return; }
  teams = poll.teams.filter(t => t.marbles > 0);
  for (const team of teams) {
    const dot = el('span', { className: 'dot' });
    dot.style.background = TEAM_COLORS[team.option];
    team.count = el('span', { className: 'num' });
    team.row = el('li', null, dot, el('span', { className: 'name', textContent: team.name }), team.count);
    $('teams').append(team.row);
  }
  // Deal the marbles team by team in turn, so no team owns the front of the pen queue.
  for (let i = 0, left = true; left; i++) { left = false; for (const team of teams) if (i < team.marbles) { race.addMarble(team); left = true; } }
  if (poll.status === 'finished') {
    showWinner(poll.teams[poll.winner.option], 'Recorded winner');
    $('status').textContent = 'Replay: the physics runs again, so marbles may fall differently.';
  } else $('status').textContent = 'The first marble to reach the bins wins for its team.';
  build(poll.seed);
}).catch(err => { $('status').textContent = err.message; });

/* ---------- every frame ---------- */
let frame = 0;
stage.onFrame((dt, now) => {
  if (!race.track) return;
  if (!paused) race.tick(dt);
  stage.animateParts(now);
  const target = race.manual || race.leader;
  stage.follow(!overview && target && target.live ? target.mesh.position : overview ? stage.home : race.track.pen.p, dt);
  if (++frame % 30) return;
  // Twice a second or so: the line under the buttons, and each team's count.
  let text = 'Overview';
  if (!overview) {
    if (!race.manual && race.gateClosed && race.queue.length) text = 'Marbles returning to the pen';
    else if (!race.manual && race.gateClosed && race.penned === race.liveCount) text = 'Gate opens in a moment';
    else if (!race.manual) text = 'Following the leader';
    else { const order = race.ranking(); text = 'Following ' + ordinal(order.indexOf(race.manual) + 1) + ' of ' + order.length + ' on the track'; }
  }
  $('focus').textContent = text;
  for (const team of teams) {
    const on = race.marbles.reduce((n, m) => n + (m.team === team && m.live ? 1 : 0), 0);
    team.count.textContent = on + ' / ' + team.marbles + ' on track';
    team.row.classList.toggle('out', on === 0);
  }
});

stage.start();
