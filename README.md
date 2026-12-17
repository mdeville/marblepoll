# Marble poll

Polls decided by a marble race.

1. The organiser creates a poll with 2 to 8 options and gets two links: a voting link to share, and a private
   organiser link.
2. Voters tick every option they like (multiple choice). They can change their vote until the poll closes.
3. The organiser ends the poll. 100 marbles are shared between the options in proportion to their votes; an option
   with at least one vote always gets a marble.
4. The organiser starts the race on a procedurally generated track (BabylonJS + cannon.js). The first marble to
   reach the bins wins for its team, and the result appears on the voting page.

The race is simulated in the organiser's browser, and that run is the one recorded. Voters see the result, and can
watch a replay afterwards; a replay runs the physics again, so its marbles may fall differently.

On the race page the camera follows the leading marble. Previous / Next pick another marble and Overview shows the
whole track; drag to orbit and scroll to zoom. With a keyboard, W A S D move the camera freely (Q / E lower and
raise it, Shift goes faster) and Escape returns to following the race.

## Run it

Node 26 or later, no dependencies to install.

```sh
nix develop        # optional: a shell with Node from nixpkgs-unstable
direnv allow       # optional: or load that shell automatically on cd
npm run dev        # http://localhost:3000, restarts on change
```

| Variable   | Default  | Purpose                              |
| ---------- | -------- | ------------------------------------ |
| `PORT`     | `3000`   | Port the server listens on           |
| `DATA_DIR` | `./data` | Where polls are stored, one JSON each |

## Deploy (Coolify)

Use the Dockerfile build pack. The container listens on port 3000 and answers `GET /healthz`. Polls live in
`/data`: add a persistent volume mounted there, or they are lost on every redeploy.

```sh
docker build -t marblepoll .
docker run -p 3000:3000 -v marblepoll-data:/data marblepoll
```

## Layout

No build step and no dependencies: the server is plain Node, and the browser loads the files in `public/` as they
are, as ES modules.

```
server/
  main.js        entry point: reads the settings, starts listening
  config.js      PORT, DATA_DIR, and the limits of a poll (options, marbles, voters)
  polls.js       the rules: create, vote, close (build the teams), record the winner
  store.js       one JSON file per poll
  app.js         HTTP: the JSON API (/api/polls), the pages, the static files
  errors.js      HttpError, an error whose message the visitor may see

public/
  index.html     setup page (/)
  poll.html      voting page (/p/<id>)
  admin.html     organiser page (/p/<id>/admin?key=…)
  race.html      the race (/p/<id>/race)
  css/           app.css for the three form pages, race.css for the race
  js/
    pages/       one script per page; race.js only checks the 3D libraries loaded, then starts race/main.js
    api.js, dom.js, colors.js, poll-ui.js     shared helpers
    race/
      main.js       wires the poll, the race, the stage and the buttons together
      race.js       the race itself: pen, gate, checkpoints, leader, finish
      stage.js      everything BabylonJS draws: lights, camera, track and marble meshes
      physics.js    the cannon.js world for a track, and our own marble-against-mesh collisions
      triangle.js   closest point on a triangle, for those collisions
      generate.js   finds a track that works: assembles candidates and test-runs them
      constants.js  dimensions of the track and marbles
      lib.js        the BabylonJS and cannon.js globals, and maths shorthands
      track/        the generator, pure data: rng.js, builder.js (lays parts), modules.js (one function
                    per track piece: funnel, loop, elevator…), assemble.js (chains the pieces from a seed)

test/            `npm test`
```

To add a track piece, write its function in `public/js/race/track/modules.js`, give it a name in `LABEL`, and add
it to a feature list in `assemble.js`.

Track pieces are built from boxes (`box`, and the helpers on top of it: `slab`, `wall`, `board`, `run`), which is
what cannon.js collides marbles with best. The loop and the funnel are truly curved: `Builder.sweep` draws an
outline along a path into a triangle mesh. Marbles collide with meshes through our own test in `physics.js`, not
cannon.js's `Trimesh`; the comment there says why.

## Tests

```sh
npm test
```

Node's built-in test runner covers the poll rules, the HTTP server (against a temporary data folder), and what can
be checked of the browser code without a browser: every script parses, and every import and `<script>` points at a
file that exists. The race itself is only tested by watching it.

## Limits worth knowing

- One vote per browser: the voter id lives in local storage, so nothing stops someone voting again from another
  browser.
- The organiser key is in the organiser URL. Anyone who has that URL can end the poll.
- BabylonJS, cannon.js and the display font load from public CDNs (jsDelivr, Google Fonts).
