// Setup page (/): write a question and its options, create the poll.
import { $, el } from '../dom.js';
import { api } from '../api.js';

const MAX_OPTIONS = 8;       // keep in step with server/config.js
const list = $('options');

function addOption() {
  const input = el('input', { type: 'text', maxLength: 60 });
  const remove = el('button', { type: 'button', textContent: 'Remove' });
  const row = el('li', { className: 'row' }, input, remove);
  remove.onclick = () => { row.remove(); renumber(); };
  list.append(row);
  renumber();
  return input;
}
function renumber() {
  const rows = [...list.children];
  rows.forEach((row, i) => {
    row.querySelector('input').placeholder = 'Option ' + (i + 1);
    row.querySelector('input').setAttribute('aria-label', 'Option ' + (i + 1));
    row.querySelector('button').disabled = rows.length <= 2;
  });
  $('add').disabled = rows.length >= MAX_OPTIONS;
}
for (let i = 0; i < 3; i++) addOption();
$('add').onclick = () => addOption().focus();

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const question = $('question').value;
  const options = [...list.querySelectorAll('input')].map(i => i.value.trim()).filter(Boolean);   // blank rows are skipped
  $('error').textContent = '';
  $('create').disabled = true;
  try {
    const made = await api('', { question, options });
    const mine = JSON.parse(localStorage.getItem('marblepoll.mine') || '[]');
    mine.unshift({ id: made.id, key: made.adminKey, question: question.trim() });
    localStorage.setItem('marblepoll.mine', JSON.stringify(mine.slice(0, 20)));
    location.href = '/p/' + made.id + '/admin?key=' + encodeURIComponent(made.adminKey);
  } catch (err) {
    $('error').textContent = err.message;
    $('create').disabled = false;
  }
});

const mine = JSON.parse(localStorage.getItem('marblepoll.mine') || '[]');
if (mine.length) {
  $('mine').hidden = false;
  $('mineList').append(...mine.map(p => el('li', null, el('a', { href: '/p/' + p.id + '/admin?key=' + encodeURIComponent(p.key), textContent: p.question }))));
}
