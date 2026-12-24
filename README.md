# Marble poll

Polls decided by a marble race.

1. The organiser creates a poll with 2 to 8 options and gets two links: a voting link to share, and a private
   organiser link.
2. Voters tick every option they like (multiple choice). They can change their vote until the poll closes.
3. The organiser ends the poll. 100 marbles are shared between the options in proportion to their votes; an option
   with at least one vote always gets a marble.
4. The server runs the race on a procedurally generated track (Rapier) and records it. The organiser plays it first
   (BabylonJS): the first marble to reach the bins wins for its team, and the result then appears on the voting page.

The race is run once, on the server, when the poll closes: neither reloading the page nor the organiser can change who
wins. Everyone watches the same recording. The winner stays secret until the organiser's screen has shown it.

On the race page the camera follows the leading marble. Previous / Next pick another marble and Overview shows the
whole track; drag to orbit and scroll to zoom. With a keyboard, W A S D move the camera freely (Q / E lower and
raise it, Shift goes faster) and Escape returns to following the race.

## Run it

Node 26 or later.

```sh
nix develop        # optional: a shell with Node from nixpkgs-unstable
direnv allow       # optional: or load that shell automatically on cd
npm install
npm run dev        # http://localhost:3000, restarts on change
```

| Variable      | Default  | Purpose                                                          |
| ------------- | -------- | ---------------------------------------------------------------- |
| `PORT`        | `3000`   | Port the server listens on                                       |
| `DATA_DIR`    | `./data` | Where polls and races are stored                                 |
| `TRUST_PROXY` | `0`      | How many reverse proxies stand in front (the Docker image: `1`)  |

## Deploy (Coolify)

Use the Dockerfile build pack. The container listens on port 3000 and answers `GET /healthz`. Polls and races live in
`/data`: add a persistent volume mounted there, or they are lost on every redeploy. A race takes
a few seconds of one CPU core and leaves a recording of one to two megabytes; races run one at a time.

```sh
docker build -t marblepoll .
docker run -p 3000:3000 -e TRUST_PROXY=0 -v marblepoll-data:/data marblepoll
```

The limits per visitor go by IP address, which the server learns from its reverse proxy. The image expects exactly one,
as with Coolify. With another in front (Cloudflare, for example) set `TRUST_PROXY=2`; with none, `TRUST_PROXY=0`. Too
low, and all visitors share one limit; too high, and anyone can dodge it.

## Layout

No build step: the server is plain Node with one dependency, the physics engine, and the browser loads the files in
`public/` as they are, as ES modules.

```
server/
  main.js        entry point: reads the settings, starts listening
  config.js      PORT, DATA_DIR, and the limits of a poll (options, marbles, voters)
  polls.js       the rules: create, vote, close (build the teams), reveal the winner
  store.js       one JSON file per poll
  races.js       runs the race of each closed poll in a worker thread, keeps the recordings
  app.js         HTTP: the JSON API (/api/polls), the pages, the static files
  limits.js      who a visitor is, and how much one may do per hour
  errors.js      HttpError, an error whose message the visitor may see
  race/
    worker.js      the worker thread: one race, start to finish
    race.js        the race itself: finds a track that works, pen, gate, checkpoints, finish
    physics.js     the only file that knows Rapier: a World of marbles on a track
    forces.js      bumper kicks and speed pads
    recorder.js    writes the recording
    track/         the generator, pure data: rng.js, builder.js (lays parts), modules.js (one function per track
                   piece: funnel, loop, elevator…), assemble.js (chains the pieces from a seed)

public/
  index.html     setup page (/)
  poll.html      voting page (/p/<id>)
  admin.html     organiser page (/p/<id>/admin?key=…)
  race.html      the race (/p/<id>/race)
  css/           app.css for the three form pages, race.css for the race
  js/
    pages/       one script per page; race.js only checks the 3D library loaded, then starts race/main.js
    api.js, dom.js, colors.js, poll-ui.js     shared helpers
    race/
      main.js       wires the poll, the player, the stage and the buttons together
      recording.js  reads a recording; describes its format
      player.js     plays it: where the marbles are, who leads, who is home
      stage.js      everything BabylonJS draws: lights, camera, track and marbles
      motion.js     where the moving parts are at a given time (used by the server too)
      vec.js        vectors and quaternions (used by the server too)
      constants.js  dimensions of the track and marbles (used by the server too)

test/            `npm test`
```

To add a track piece, write its function in `server/race/track/modules.js`, give it a name in `LABEL`, and add
it to a feature list in `assemble.js`.

Straight track pieces are built from boxes (`box`, and the helpers on top of it: `slab`, `wall`, `board`, `run`).
Bends, the helix, the loop and the funnel are truly curved: `Builder.sweep` draws an outline along a path into a
triangle mesh, and `lane` and `bend` use it for whole lanes. In `physics.js` a mesh becomes a Rapier trimesh with
`FIX_INTERNAL_EDGES`, so marbles do not trip over the edges inside a smooth surface.

## Tests

```sh
npm test
```

Node's built-in test runner covers the poll rules, the HTTP server (against a temporary data folder), the race (tracks
from many seeds, and that a seed always gives the same race and recording), and what can be checked of the browser code
without a browser: every script parses, and every import and `<script>` points at a file that exists. How it looks is
only tested by watching it.

## Limits worth knowing

- A visitor (an IP address) can create 20 polls and end 10 per hour. People behind one office or school connection
  share that. At most 20 races wait at a time. All are in `server/config.js`.
- Recordings are deleted after 90 days. The poll keeps its winner but loses its replay.
- One vote per browser: the voter id lives in local storage, so nothing stops someone voting again from another
  browser.
- The organiser key is in the organiser URL. Anyone who has that URL can end the poll.
- Polls finished before races were recorded keep their winner but have no replay.
- BabylonJS and the display font load from public CDNs (jsDelivr, Google Fonts).
