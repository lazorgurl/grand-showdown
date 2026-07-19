# THE GRAND SHOWDOWN 💥

![street view of the arena](docs/screenshot.png)

A web-based clone of **THE FINALS** — the arena-based, fully-destructible combat
game show. Four teams of three battle over cash in a night-time arena where
**every building can be blown apart and structurally collapse**.

Built with [Three.js](https://threejs.org) (rendering) and
[cannon-es](https://github.com/pmndrs/cannon-es) (physics). No art assets —
all visuals are procedural and all audio is synthesized live in WebAudio.

## Run it

```bash
npm install
npm run dev
```

Then open the printed URL (default http://localhost:5173) in Chrome/Edge/Firefox,
click **ENTER THE ARENA**, pick a build, and **DEPLOY**.

Production build: `npm run build` → `npm run preview`.

## The game

- **Mode: Cashout.** A vault of cash appears in the arena. Grab it (hold `E`),
  carry it to a cashout station (A or B), deposit (hold `E`), then defend the
  station for 75 s while the cash banks. Enemies can **steal** the cashout by
  channeling on the station. Kills earn $200, a completed cashout banks $10,000.
  Most cash when the 8-minute timer hits zero wins.
- **4 teams × 3 contestants** — you plus 11 bots (The Overdogs, The Socialites,
  The Jet Setters, The Big Splash), with respawns, kill feed, announcer, and a
  live leaderboard.
- **Full physics destruction.** Buildings are assembled from hundreds of chunks
  with hit points. Grenades, explosive barrels, and sustained gunfire blow chunks
  into physical debris — and anything left structurally unsupported **collapses**.
  Blow out a building's ground floor and the whole thing pancakes. Destruction
  also re-opens navigation routes for the bots.

### Builds

| Build  | HP  | Speed  | Weapon    | Grenades |
|--------|-----|--------|-----------|----------|
| Light  | 150 | fastest| XP-54 SMG | 2        |
| Medium | 250 | balanced| AKM Rifle| 2        |
| Heavy  | 350 | slow   | M60 LMG   | 3        |

(You can swap builds on the respawn screen with `1` / `2` / `3`.)

### Controls

| Input | Action |
|-------|--------|
| `W A S D` | Move |
| `Shift` | Sprint |
| `Space` | Jump |
| `C` (while sprinting) | Slide |
| Mouse / `LMB` | Aim / fire |
| `RMB` | ADS (aim down sights) |
| `R` | Reload |
| `G` | Frag grenade (destroys buildings!) |
| `E` (hold) | Pick up cash / deposit / steal cashout |
| `Esc` | Pause |

Jump pads (glowing cyan discs) launch you onto rooftops. Red barrels explode —
chain them into walls for maximum demolition.

## Tech notes

- **Destruction** — one `InstancedMesh` for all static chunks, one pooled
  `InstancedMesh` for physics debris; structural integrity is a union-find
  connectivity check from ground-anchored chunks (`src/core/connectivity.js`),
  debounced and cascaded after each explosion. Static bodies exclude each other
  from their collision masks, which halves broadphase cost with ~1,500 chunks.
- **Readability** — enemies wear glowing team accents + a team-colored chevron
  overhead; teammates get a cyan ring; aiming at an enemy shows their name and
  HP bar. Streets are lit by real point lights (kept few on purpose — forward
  rendering pays per light per fragment).
- **Bots** — grid A* (`src/core/astar.js`) with corner-cut prevention and path
  smoothing, rebuilt incrementally as chunks are destroyed; layered
  objective/combat AI (grab cash, deposit, defend, steal, strafe-and-shoot
  with reaction times and aim error).
- **Audio** — every sound (gunfire, explosions, crowd swells, cha-ching) is
  synthesized from oscillators + filtered noise. The announcer is a set of
  **pre-rendered voice lines** (ElevenLabs, played back through WebAudio with a
  stadium slapback echo — no runtime TTS, no main-thread hitches).
  To regenerate or re-voice the lines: put `ELEVENLABS_API_KEY=sk_...` in
  `.env` (never committed) and run `node tools/gen-voice.mjs --force`
  (edit the line text in `src/voice-lines.js`, voice preference in the script).

## Tests

```bash
npm test     # unit tests: A*, structural connectivity, scoring
npm run smoke  # headless-Chrome end-to-end: boot, match, destruction, cashout, rematch
npm run shots  # captures screenshots into ./shots
```
