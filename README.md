# Marble poll

Polls decided by a marble race.

1. The organiser creates a poll with 2 to 8 options and gets two links: a voting link to share, and a private
   organiser link.
2. Voters tick every option they like (multiple choice). They can change their vote until the poll closes.
3. The organiser ends the poll. 48 marbles are shared between the options in proportion to their votes; an option
   with at least one vote always gets a marble.
4. The organiser starts the race on a procedurally generated track (BabylonJS + cannon.js). The first marble to
   reach the bins wins for its team, and the result appears on the voting page.

The race is simulated in the organiser's browser, and that run is the one recorded. Voters see the result, and can
watch a replay afterwards; a replay runs the physics again, so its marbles may fall differently.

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

- `server.js` — static pages and the JSON API (`/api/polls`)
- `public/index.html` — setup screen
- `public/poll.html` — voting page (`/p/<id>`)
- `public/admin.html` — organiser page (`/p/<id>/admin?key=…`)
- `public/race.html` — the race (`/p/<id>/race`)

## Limits worth knowing

- One vote per browser: the voter id lives in local storage, so nothing stops someone voting again from another
  browser.
- The organiser key is in the organiser URL. Anyone who has that URL can end the poll.
- BabylonJS, cannon.js and the display font load from public CDNs (jsDelivr, Google Fonts).
