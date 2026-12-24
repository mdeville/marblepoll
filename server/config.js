// Settings: what the environment can change, and the limits of a poll.
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');

export const PORT = Number(process.env.PORT) || 3000;
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
export const PUBLIC_DIR = path.join(ROOT, 'public');

// Reverse proxies in front of the server that add to X-Forwarded-For. Too low, and all visitors share one limit; too
// high, and a visitor can pretend to be someone else.
export const TRUST_PROXY = Number(process.env.TRUST_PROXY) || 0;

export const MAX_OPTIONS = 8;        // one marble colour per option; keep in step with public/js/pages/index.js
export const TOTAL_MARBLES = 100;    // shared between the teams in proportion to their votes
export const MAX_VOTERS = 5000;
export const RACE_TIMEOUT = 10 * 60 * 1000;   // ms; a race takes about ten seconds of computing
export const RACE_RETRY = 60 * 1000;          // ms before a race that failed is tried again, on another track
export const RACE_KEEP = 90 * 24 * 60 * 60 * 1000;      // ms a recording is kept; public/js/race/main.js and pages/admin.js say 90 days
export const MAX_QUEUE = 20;         // races waiting or running; beyond that, polls cannot be closed for a moment
export const LIMIT_PERIOD = 60 * 60 * 1000;   // ms; the two limits below are per visitor and per period
export const MAX_CREATED = 20;
export const MAX_CLOSED = 10;        // lower: each one costs a race
export const MAX_CACHED = 500;       // polls kept in memory
export const MAX_BODY = 16 * 1024;   // bytes of JSON a request may carry
