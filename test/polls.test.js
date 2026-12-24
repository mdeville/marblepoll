// The rules of a poll, without HTTP or storage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOTAL_MARBLES, MAX_OPTIONS } from '../server/config.js';
import { createPoll, buildTeams, publicView, vote, closePoll, setResult, reveal, requireRace } from '../server/polls.js';

const voterId = n => 'voter-' + String(n).padStart(12, '0');
function pollWith(options, ballots = []) {
  const poll = createPoll('abcd2345', { question: 'Lunch?', options });
  ballots.forEach((choices, n) => vote(poll, { voter: voterId(n), choices }));
  return poll;
}
const marblesOf = poll => buildTeams(poll).map(t => t.marbles);
const sum = list => list.reduce((a, b) => a + b, 0);

test('createPoll tidies the text and refuses bad input', () => {
  const poll = createPoll('abcd2345', { question: '  Where   to? ', options: [' A ', 'B'] });
  assert.equal(poll.question, 'Where to?');
  assert.deepEqual(poll.options, ['A', 'B']);
  assert.equal(poll.status, 'open');
  assert.throws(() => createPoll('abcd2345', { question: 'Q', options: ['only one'] }), { status: 400 });
  assert.throws(() => createPoll('abcd2345', { question: 'Q', options: ['Same', 'same'] }), { status: 400 });
  assert.throws(() => createPoll('abcd2345', { question: '', options: ['A', 'B'] }), { status: 400 });
  const tooMany = Array.from({ length: MAX_OPTIONS + 1 }, (_, i) => 'Option ' + i);
  assert.throws(() => createPoll('abcd2345', { question: 'Q', options: tooMany }), { status: 400 });
});

test('teams share every marble in proportion to the votes', () => {
  const marbles = marblesOf(pollWith(['A', 'B', 'C'], [[0], [0, 1], [2]]));
  assert.equal(sum(marbles), TOTAL_MARBLES);
  assert.equal(marbles[0], 2 * marbles[1]);
  assert.equal(marbles[1], marbles[2]);
});

test('an option with no vote gets no marble, and one with a single vote always gets one', () => {
  const ballots = Array.from({ length: 400 }, () => [0]);
  ballots.push([1]);
  const marbles = marblesOf(pollWith(['Popular', 'Lonely', 'Ignored'], ballots));
  assert.equal(sum(marbles), TOTAL_MARBLES);
  assert.equal(marbles[1], 1);
  assert.equal(marbles[2], 0);
});

test('with no vote at all, the options share the marbles equally', () => {
  const marbles = marblesOf(pollWith(['A', 'B', 'C', 'D']));
  assert.equal(sum(marbles), TOTAL_MARBLES);
  assert.ok(Math.max(...marbles) - Math.min(...marbles) <= 1);
});

test('a vote can be changed, and bad votes are refused', () => {
  const poll = pollWith(['A', 'B'], [[0]]);
  vote(poll, { voter: voterId(0), choices: [1, 1] });
  assert.deepEqual(poll.votes[voterId(0)], [1]);
  assert.throws(() => vote(poll, { voter: 'short', choices: [0] }), { status: 400 });
  assert.throws(() => vote(poll, { voter: voterId(1), choices: [] }), { status: 400 });
  assert.throws(() => vote(poll, { voter: voterId(1), choices: [2] }), { status: 400 });
});

test('voters do not see the running count while the poll is open, the organiser does', () => {
  const poll = pollWith(['A', 'B'], [[0]]);
  assert.equal(publicView(poll, { voter: voterId(0) }).counts, undefined);
  assert.deepEqual(publicView(poll, { voter: voterId(0) }).myChoices, [0]);
  assert.equal(publicView(poll, { key: 'wrong' }).isAdmin, false);
  assert.deepEqual(publicView(poll, { key: poll.adminKey }).counts, [1, 0]);
  assert.equal(publicView(poll).adminKey, undefined);
});

test('a poll goes open, closed, finished, and only the organiser moves it on', () => {
  const poll = pollWith(['A', 'B'], [[0]]);
  const key = poll.adminKey;
  assert.throws(() => closePoll(poll, { key: 'wrong' }), { status: 403 });
  assert.throws(() => reveal(poll, { key }), { status: 409 });

  closePoll(poll, { key });
  assert.equal(poll.status, 'closed');
  assert.ok(Number.isInteger(poll.seed));
  assert.throws(() => vote(poll, { voter: voterId(5), choices: [0] }), { status: 409 });
  assert.throws(() => closePoll(poll, { key }), { status: 409 });
  assert.throws(() => reveal(poll, { key }), { status: 409 });                       // the race is still being run

  setResult(poll, 0);
  assert.equal(poll.status, 'closed');
  assert.throws(() => reveal(poll, { key: 'wrong' }), { status: 403 });
  reveal(poll, { key, option: 1 });                                                  // the organiser has no say in who won
  assert.equal(poll.status, 'finished');
  assert.deepEqual(publicView(poll).winner, { option: 0, name: 'A' });
});

test('until the organiser has shown the race, nothing gives the winner away', () => {
  const poll = pollWith(['A', 'B'], [[0]]);
  closePoll(poll, { key: poll.adminKey });
  setResult(poll, 0);
  for (const viewer of [{}, { key: poll.adminKey }]) {
    const view = publicView(poll, viewer);
    for (const secret of ['winner', 'result', 'seed']) assert.equal(view[secret], undefined, secret);
  }
  assert.throws(() => requireRace(poll, {}), { status: 403 });
  requireRace(poll, { key: poll.adminKey });
  reveal(poll, { key: poll.adminKey });
  requireRace(poll, {});
});
