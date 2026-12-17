// Marble poll server: static pages plus a small JSON API. No dependencies; one JSON file per poll in DATA_DIR.
import http from 'node:http';
import { PORT, DATA_DIR, PUBLIC_DIR } from './config.js';
import { createStore } from './store.js';
import { createApp } from './app.js';

const server = http.createServer(createApp({ store: createStore(DATA_DIR), publicDir: PUBLIC_DIR }));

server.listen(PORT, () => console.log('Marble poll listening on 0.0.0.0:' + PORT + ', data in ' + DATA_DIR));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)));
