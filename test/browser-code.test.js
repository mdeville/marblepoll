// The browser code has no build step to catch mistakes, so check here what can be checked without a browser:
// every script parses, and every import and page reference points at a file that exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PUBLIC_DIR } from '../server/config.js';

const files = fs.readdirSync(PUBLIC_DIR, { recursive: true }).map(f => path.join(PUBLIC_DIR, f));
const scripts = files.filter(f => f.endsWith('.js')), pages = files.filter(f => f.endsWith('.html'));

test('every browser script parses', () => {
  assert.ok(scripts.length > 10);
  for (const file of scripts) execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
});

test('every import points at a file that exists', () => {
  for (const file of scripts) {
    const source = fs.readFileSync(file, 'utf8');
    for (const [, target] of source.matchAll(/\bfrom '([^']+)'|\bimport\('([^']+)'\)/g).map(m => [m[0], m[1] || m[2]]))
      assert.ok(fs.existsSync(path.resolve(path.dirname(file), target)), path.relative(PUBLIC_DIR, file) + ' imports ' + target);
  }
});

test('every page loads scripts and styles that exist', () => {
  assert.equal(pages.length, 4);
  for (const page of pages) {
    const local = [...fs.readFileSync(page, 'utf8').matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map(m => m[1]);
    assert.ok(local.length >= 2, path.basename(page));
    for (const url of local) assert.ok(fs.existsSync(path.join(PUBLIC_DIR, url)), path.basename(page) + ' loads ' + url);
  }
});
