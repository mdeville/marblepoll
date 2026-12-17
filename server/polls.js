// The rules of a poll: open -> closed (teams built) -> finished (winner recorded). These functions check a request
// and change the poll object in memory; saving it is the caller's job.
import crypto from 'node:crypto';
import { HttpError, bad } from './errors.js';
import { MAX_OPTIONS, MAX_VOTERS, TOTAL_MARBLES } from './config.js';

function cleanText(value, max, what) {
  if (typeof value !== 'string') throw bad(what + ' is required.');
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) throw bad(what + ' is required.');
  if (text.length > max) throw bad(what + ' is limited to ' + max + ' characters.');
  return text;
}

export function createPoll(id, body) {
  const question = cleanText(body.question, 200, 'The question');
  if (!Array.isArray(body.options)) throw bad('Options are required.');
  const options = body.options.map(o => cleanText(o, 60, 'Each option'));
  if (options.length < 2 || options.length > MAX_OPTIONS) throw bad('A poll takes 2 to ' + MAX_OPTIONS + ' options.');
  if (new Set(options.map(o => o.toLowerCase())).size !== options.length) throw bad('Two options have the same name.');
  return {
    id, adminKey: crypto.randomBytes(18).toString('base64url'), question, options,
    status: 'open', votes: {}, teams: null, seed: null, winner: null, createdAt: new Date().toISOString()
  };
}

export function countVotes(poll) {
  const counts = poll.options.map(() => 0);
  for (const choices of Object.values(poll.votes)) for (const i of choices) counts[i]++;
  return counts;
}

// Share TOTAL_MARBLES between the options in proportion to their votes (largest remainder). An option with at
// least one vote always gets a marble; an option with none gets none. With no vote at all, every option is equal.
export function buildTeams(poll) {
  const counts = countVotes(poll);
  const total = counts.reduce((a, b) => a + b, 0);
  const weights = total ? counts : counts.map(() => 1);
  const sum = weights.reduce((a, b) => a + b, 0);
  const quota = weights.map(w => w / sum * TOTAL_MARBLES);
  const marbles = quota.map(Math.floor);
  const byRemainder = quota.map((q, i) => i).sort((a, b) => (quota[b] - marbles[b]) - (quota[a] - marbles[a]));
  for (let k = 0, left = TOTAL_MARBLES - marbles.reduce((a, b) => a + b, 0); k < left; k++) marbles[byRemainder[k]]++;
  for (let i = 0; i < marbles.length; i++) {
    if (weights[i] > 0 && marbles[i] === 0) { marbles[i] = 1; marbles[marbles.indexOf(Math.max(...marbles))]--; }
  }
  return poll.options.map((name, i) => ({ option: i, name, votes: counts[i], marbles: marbles[i] }));
}

function sameKey(poll, key) {
  if (typeof key !== 'string') return false;
  const a = Buffer.from(key), b = Buffer.from(poll.adminKey);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function requireAdmin(poll, body) {
  if (!sameKey(poll, body.key)) throw new HttpError(403, 'This action needs the organiser link.');
}

// What one viewer may see of a poll. `key` is the organiser key and `voter` the voter id, when the viewer sent them.
export function publicView(poll, { key, voter } = {}) {
  const isAdmin = sameKey(poll, key);
  const view = {
    id: poll.id, question: poll.question, options: poll.options, status: poll.status,
    voters: Object.keys(poll.votes).length, isAdmin, totalMarbles: TOTAL_MARBLES
  };
  // Voters do not see the running count while the poll is open, so it cannot steer their vote.
  if (isAdmin || poll.status !== 'open') view.counts = countVotes(poll);
  if (poll.status !== 'open') { view.teams = poll.teams; view.seed = poll.seed; }
  if (poll.status === 'finished') view.winner = poll.winner;
  if (typeof voter === 'string' && voter && Object.hasOwn(poll.votes, voter)) view.myChoices = poll.votes[voter];
  return view;
}

export function vote(poll, body) {
  if (poll.status !== 'open') throw new HttpError(409, 'This poll is closed.');
  if (typeof body.voter !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(body.voter)) throw bad('Missing voter id.');
  if (!Array.isArray(body.choices)) throw bad('Pick at least one option.');
  const choices = [...new Set(body.choices)].sort((a, b) => a - b);
  if (!choices.length) throw bad('Pick at least one option.');
  if (!choices.every(i => Number.isInteger(i) && i >= 0 && i < poll.options.length)) throw bad('Unknown option.');
  if (!Object.hasOwn(poll.votes, body.voter) && Object.keys(poll.votes).length >= MAX_VOTERS) throw new HttpError(409, 'This poll is full.');
  poll.votes[body.voter] = choices;
}

export function closePoll(poll, body) {
  requireAdmin(poll, body);
  if (poll.status !== 'open') throw new HttpError(409, 'This poll is already closed.');
  poll.status = 'closed';
  poll.teams = buildTeams(poll);
  poll.seed = 10000 + crypto.randomInt(90000);       // the race page builds the track from this
  poll.closedAt = new Date().toISOString();
}

export function recordWinner(poll, body) {
  requireAdmin(poll, body);
  if (poll.status === 'open') throw new HttpError(409, 'Close the poll before the race.');
  if (poll.status === 'finished') return;            // the first result stands
  const team = poll.teams.find(t => t.option === body.option);
  if (!team || team.marbles === 0) throw bad('That option has no marble in the race.');
  poll.status = 'finished';
  poll.winner = { option: team.option, name: team.name };
  poll.finishedAt = new Date().toISOString();
}
