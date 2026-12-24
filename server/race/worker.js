// Worker thread: runs one race away from the server's event loop, and hands back its winner and compressed recording.
import { parentPort, workerData } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { runRace, lineUp } from './race.js';

const { seed, teams } = workerData;
const { winner, home, recording } = runRace(seed, lineUp(teams));
parentPort.postMessage({ winner, home, recording: gzipSync(recording) });
