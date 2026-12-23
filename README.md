# Cueza

Pool in your browser. No ads.

Cueza is a real-time online 8-ball game. You can play ranked or casual matchmaking, public and private rooms, a rule-based **Computer** opponent (4 levels) and a search-based **AI** opponent (5 levels). It also has XP and levels, Elo ratings with rank tiers, seasonal leaderboards, friends and chat, and an admin area.

Every shot is simulated on the server. Clients send only what the player intends to do (aim, power, spin, cue-ball placement). The server runs the physics and the rules and broadcasts the result. A client cannot fake a pot, a win, XP or rating.

```
engine/     Shared TypeScript package: deterministic physics, 8-ball rules, Computer & AI players
backend/    Express 5 + Socket.IO + MongoDB (Mongoose) + Redis API and game server
frontend/   Next.js 16 (App Router) + React 19 + Tailwind 4 + Zustand + Framer Motion web app
```

---

## Quick start

### Option A: everything in Docker

```bash
# One-time: the API refuses to start without its own signing secret (kept in .env, which git ignores)
echo "JWT_ACCESS_SECRET=$(node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))")" >> .env

docker compose up --build
```

This stack is for local use only: its databases have no passwords and listen on this computer only.

- Web app: http://localhost:3002
- API: http://localhost:4002 (`/api/health`, `/api/ready`)

### Option B: databases in Docker, apps with npm (best for development)

Requirements: Node.js 20.19+ (22 recommended), Docker.

```bash
# 1. One-time: this repo now uses npm workspaces. If you have node_modules folders
#    left inside backend/ or frontend/ from an older checkout, delete them,
#    along with the old backend/package-lock.json and frontend/package-lock.json.
npm install                        # at the repository root

# 2. Databases (MongoDB as a single-node replica set, so transactions work, plus Redis)
docker compose up -d mongo redis

# 3. Configuration
cp backend/.env.example backend/.env       # works as-is for local development
cp frontend/.env.example frontend/.env.local

# 4. Run (two terminals). Both commands build the shared engine first.
npm run dev:backend                # http://localhost:4002
npm run dev:frontend               # http://localhost:3002
```

**Make yourself an admin:** register in the web app, then run
`npm run make-admin -w backend -- <username-or-email>` and sign in again.

**Emails:** if neither `BREVO_API_KEY` nor `SMTP_URL` is set, verification and password-reset emails are written to the API log, so you can click the links locally. In production, one of them is required, and Brevo is used if both are set. Use `BREVO_API_KEY` on Render's free plan, which blocks SMTP ports; `MAIL_FROM` must be a sender or domain verified in Brevo. Each email is a Handlebars template (HTML + plain text) in `backend/src/modules/mailer/template`, registered in `compiled-templates.ts` and sent with `mailer.sendMail({ to, subject, templateKey, context })`.

**Avatars:** players pick from a built-in set; nothing is uploaded. To add one, add its id to `backend/src/modules/users/avatars.ts` and its artwork to `frontend/components/ui/avatars.tsx`.

---

## Scripts

| Where | Command | What it does |
|---|---|---|
| root | `npm run build` | Build engine, API and web app |
| root | `npm run typecheck` | Type-check all three packages |
| root | `npm test` | Engine tests + API tests |
| engine | `npm test -w engine` | Physics, rules and bot tests |
| backend | `npm test -w backend` | Unit + Redis/Socket.IO integration (+ MongoDB integration when `TEST_MONGODB_URI` is set) |
| backend | `npm run make-admin -w backend -- <user>` | Grant the admin role |

### Tests

- **engine** (31 tests): ball motion, collisions, follow/draw, cushions, pockets, determinism, no overlaps after 60 random hard shots, simultaneous collisions on the break, every 8-ball rule and foul, shot validation, and bots that only ever make legal requests, including a fallback when snookered. Bot-vs-bot games are played to completion at every difficulty, and stronger levels beat weaker ones.
- **backend** (36 tests, plus 7 MongoDB tests that run when a database is available):
  - Unit: Elo, rank tiers, XP (bonuses, caps, daily challenges, uncounted matches), level curve, matchmaking window, chat filter.
  - Redis matchmaking: pairing and windows, never self-paired, no double queueing. A concurrency test runs 40 players through two competing service instances and checks that everyone is paired exactly once.
  - Socket.IO, real Redis, in-process server:
    - Full room lifecycle with both clients receiving identical state.
    - Rejection of out-of-turn, stale, invalid and duplicate shots.
    - Only one of two simultaneous shots is accepted.
    - Shots are refused while balls are still moving.
    - Room authorisation, one game per player.
    - Disconnect and reconnect, including reconnect tokens.
    - Abandonment settled exactly once, and concurrent completion settled once.
    - Ready timeout, matchmaking over sockets, chat filtering and blocks.
    - A full online game played to completion, then a rematch.
    - A full game against a computer opponent that moves on its own.
  - MongoDB (`test/mongo.integration.test.ts`):
    - Register, login and duplicates.
    - Refresh-token rotation, and reuse detection that revokes the whole session family.
    - Reset tokens.
    - Exactly-once ratings, XP and stats under four concurrent finalisations.
    - Casual games leave rating unchanged; early abandons are voided; anti-farming applies.

```bash
docker compose up -d mongo redis
TEST_MONGODB_URI="mongodb://127.0.0.1:27017/cueza-test?directConnection=true" npm test -w backend
```

Integration tests use Redis database 15 by default (`TEST_REDIS_URL` overrides it) and flush it.

---

## Architecture

```
Browser ──HTTP──▶ Next.js /api proxy ──▶ Express ──▶ MongoDB  (users, profiles, matches, social, seasons, settings)
   │                                        │
   └──WebSocket (Socket.IO, direct)──▶ Gateway ──▶ RoomService ──▶ Redis  (rooms, locks, timers, queues, presence)
                                                      │
                                                      └──▶ @cueza/engine (physics + rules + bots)
```

### Shared engine (`engine/`)

The same code runs on the server (authoritative) and in the browser (aim guide, the landing-page demo).

- **`physics.ts`**: a purpose-built, deterministic solver. Matter.js and Planck.js were considered and rejected: general rigid-body engines lose energy in ball-ball impacts, need extra work to avoid tunnelling at break speed, and are slower for the thousands of simulations the AI runs.
  - Adaptive time step: no ball moves more than 35% of its radius per step, so there is no tunnelling at any speed.
  - Positional overlap resolution plus impulses, over several passes per step. This handles clusters and the break.
  - Cloth friction is `a + k·v`, so balls always stop in finite time.
  - Cushions are line segments with real pocket jaws.
  - Spin: follow and draw are released after contact, side spin acts off cushions, and english causes a small squirt.
  - The inner loop uses only IEEE-exact operations (+ − × ÷ √), so results are reproducible.
- **`eightball.ts`**: racking, shot validation, fouls, groups, ball in hand, winning and losing. All of it is pure functions.
- **`ai/`**: two families of opponent, described in [Opponents](#opponents) below.

### Server-authoritative multiplayer

1. The client emits `game:shoot { roomId, seq, shotId, shot }`.
2. The server takes the room's Redis lock. It rejects the shot if:
   - it is not that player's turn;
   - `seq` is stale;
   - the previous shot's balls are still moving;
   - the shot is invalid (power, spin, placement).
3. If the same `shotId` arrives again, the server returns the original acknowledgement instead of replaying the shot.
4. The server runs the physics and rules, stores the new state with `seq + 1`, and broadcasts `game:shot`. That message contains the shot, the outcome, the new state and the recorded trajectory (30 fps, 0.1 mm integers).
5. Both clients animate the server's trajectory and then adopt the server's state. They never run their own competitive simulation.
6. Any gap in sequence numbers triggers `room:sync`.

### Room lifecycle

`WAITING → MATCHED → READY → PLAYING → COMPLETED`, plus `CANCELLED` (host left, ready timeout, room expired) and `ABANDONED`.

### Timers

Timers sit in a Redis sorted set. Every instance polls it, and the `ZREM` call decides which instance runs a given job, so each timer fires exactly once across the cluster. The timed jobs are:
- the shot clock (expiry is a foul; three in a row forfeits);
- the ready timeout;
- the reconnect grace period, after which an absent player forfeits;
- waiting-room expiry;
- bot turns;
- finalisation retry.

### Disconnects

When a player disconnects, the other player is notified and a grace timer starts (default 60 s). If the player reconnects, their room is restored automatically. The `room:resume` event and the reconnect tokens from `room:rejoin` cover tab reloads.

### Socket events

| Client → server (all acknowledged) | Server → client |
|---|---|
| `matchmaking:join {pool}` · `matchmaking:leave` · `matchmaking:status` | `matchmaking:found` · `matchmaking:cancelled` |
| `room:create {visibility}` · `room:create-solo {mode, difficulty}` · `room:join {roomId \| code}` · `room:leave` · `room:sync` · `room:rejoin {token}` · `room:rematch` · `rooms:list` | `room:update` · `room:cancelled` · `room:rematch` · `room:resume` |
| `player:ready` | `game:start` · `game:turn` · `game:state` |
| `game:aim` (relayed, throttled) · `game:shoot` · `game:concede` | `game:aim` · `game:shot` · `game:ball-pocketed` · `game:foul` · `game:bot-thinking` · `game:completed` |
| `chat:message` · `invite:send` | `chat:message` · `invite:received` · `notification` · `notification:removed` · `player:disconnect` · `player:reconnect` |

Every event is validated with zod and rate-limited per user in Redis. Exceeding limits records an integrity flag.

### Matchmaking

Each pool (`ranked`, `casual`) is a Redis sorted set of players by rating. Pairing is a Lua script, which Redis runs atomically. The script:
- checks the searcher is still queued;
- picks the closest-rated other player inside the allowed window;
- removes both from the queue.

Duplicate matches and self-matches are therefore impossible, even with many instances. The window starts at ±75 and grows by 10 per second up to ±600. A sweep, run by one instance at a time under a lock, retries everyone as their windows grow. A player can be in only one queue and one room at a time (`user:room:<id>` is claimed with `SET NX`).

### Results, ratings and XP: exactly once

`results.service.ts` settles each match once:

1. A single atomic `findOneAndUpdate({ resultProcessed: false })` claims the match. Later or duplicate attempts read the stored result.
2. Each profile update is guarded by `appliedMatchIds: { $ne: matchId }`, so a retry can never double-count.
3. With a replica set (`MONGO_TRANSACTIONS=1`), the claim and all profile updates run in one transaction.
4. On startup, `reconcileRewards()` completes any match that was claimed but not fully applied.

**Ratings** use Elo. K is 40 for players with fewer than 30 rated games, 24 normally, and 16 above 2000. The `RatingSystem` interface and the stored `ratingDeviation` leave room to switch to Glicko-2. Only ranked matchmaking games change rating. Rank tiers are configurable: Rookie, Amateur, Contender, Skilled, Professional, Elite, Master, Grandmaster.

**XP** is separate from rating; grinding XP never raises your rank. Awards include:
- completing a match;
- winning;
- an upset bonus for beating a higher-rated opponent;
- a streak bonus;
- daily challenges: first win, and three matches played.

Bot games are scaled by difficulty. The amounts are configurable in the admin area.

**Anti-farming:**
- Games under 6 shots earn no XP.
- Games abandoned that early are voided.
- After 4 counted games between the same two accounts in 24 hours (conceded and abandoned games included), further games stop counting and are flagged.

**Seasons:** starting a new season creates fresh per-season stat rows. Old seasons and all-time profiles are kept.

### Anti-cheat summary

- Outcomes, XP and ratings never come from the client.
- Shots are validated: power range, spin magnitude, turn ownership, ball-in-hand placement inside the legal zone, and no overlapping balls.
- No new shot is accepted until the previous one has finished animating.
- Sequence numbers reject stale shots, and idempotent shot ids absorb duplicates.
- Every room change is serialised under a lock.
- Only room members can read or act on a room.
- Event rate limits and invalid shots are recorded as integrity flags in the admin area.
- Suspensions take effect immediately: the account's tokens and sessions are revoked and its open sockets are closed.

### Opponents

- **Computer** (rule-based): ghost-ball geometry ranks every makeable pot. Higher levels check their favourites with the physics engine, try speed and spin variations for position play, and (Expert) play safeties and test options against several noisy executions.
- **AI** (search-based, modular): `ShotGenerator`s propose shots (direct, bank, safety, kick). Speed and spin variants are expanded. A Monte Carlo search simulates each one several times with the bot's own execution error. The `Evaluator` scores the result: win/loss, keeping the turn, the run-out position left for itself, and the chances left for the opponent. Master adds a second ply.
- Difficulty changes how much a bot thinks, not just its accuracy. The search yields to the event loop, so it never stalls other matches (Master takes about 0.2–0.8 s per shot).
- No LLM is called during play.

### Authentication

- Passwords are hashed with scrypt.
- Sign-in is limited per account (10 attempts per username or email in 15 minutes) as well as per IP. A successful sign-in or a password reset clears the count.
- Every request and socket connection is checked against the account's current status, role and `tokenVersion`. Changing or resetting a password, signing out everywhere and suspension raise `tokenVersion` and close open sockets, so old access tokens stop working at once.
- Short-lived JWT access tokens are kept in memory in the browser.
- Refresh tokens are rotated and live in an httpOnly, SameSite=Lax cookie scoped to `/api/auth`. Cookie-authenticated endpoints also require an `X-Requested-With` header against CSRF.
- Reusing a rotated refresh token revokes the whole session family.
- Email verification and password reset use single-use hashed tokens.
- Users can list and revoke their sessions, or sign out everywhere. Revoking a single session stops it refreshing; its current access token lasts until it expires (15 minutes), and an open socket until it disconnects.

---

## 8-ball rules used

The rules follow the WPA rules with these simplifications:
- Pockets are not called.
- Pocketing the 8 on the break re-spots it.
- An illegal break is a normal foul: the opponent gets ball in hand. There is no re-rack option.

Fouls are a scratch, no contact, wrong ball first, no rail after contact, an illegal break, or running out of shot time. After a foul the opponent gets ball in hand anywhere on the table (behind the head string after a scratch on the break). Pocketing the 8 before your group is cleared, or on a foul, loses the game.

---

## Production deployment

1. **MongoDB:** use a replica set (Atlas, or self-hosted with 3 members) and set `MONGO_TRANSACTIONS=1`.
2. **Redis:** use one Redis (or Sentinel) shared by all API instances. It holds rooms, locks, timers, queues, presence, rate limits and Socket.IO adapter pub/sub.
3. **API:** build `backend/Dockerfile` from the repo root and run as many instances as you need. Instances need no sticky sessions for state. Socket.IO's HTTP long-polling fallback does need sticky sessions at the load balancer; WebSocket-only clients do not.
   - Required: `NODE_ENV=production`, `MONGODB_URI`, `REDIS_URL`, `JWT_ACCESS_SECRET` (48 random bytes; the API refuses to start with fewer than 32 characters), `CORS_ORIGIN`, `APP_URL`, `BREVO_API_KEY` (or `SMTP_URL`), `MAIL_FROM`.
   - If `NODE_ENV` is missing or is anything but `development` or `test`, production rules apply.
   - Behind a proxy: `TRUST_PROXY` is the number of proxies in front of the API, counting the web app's `/api` proxy. Without it all players share one per-IP limit.
   - Over HTTPS: `COOKIE_SECURE=1`.
   - Leave `COOKIE_DOMAIN` empty: the web app proxies `/api`, so the refresh cookie belongs to its own domain.
4. **Web:** build `frontend/Dockerfile` with `--build-arg NEXT_PUBLIC_API_URL=https://api.your-domain`. Add `--build-arg NEXT_PUBLIC_BUY_ME_A_COFFEE_URL=…` to show the support link.
   - `NEXT_PUBLIC_API_URL` is where browsers open Socket.IO and where the web app proxies `/api`. Set `API_PROXY_TARGET` only if the web server reaches the API at another address. Both are read at build time.
5. **Health checks:**
   - `GET /api/health` is liveness.
   - `GET /api/ready` checks MongoDB and Redis, for readiness.
   - SIGTERM shuts down gracefully: it stops timers and matchmaking, then closes sockets, HTTP, MongoDB and Redis.
6. **Logs** are structured JSON (pino), with authorisation headers, cookies and passwords redacted.

---

## Status and what remains

Everything in the spec is implemented and wired together. Known limits:

- **MongoDB integration tests** (`backend/test/mongo.integration.test.ts`) were written but have **not yet been run**. The environment this was built in had no MongoDB server. Run them with the command in [Tests](#tests). The Redis and Socket.IO suites, and the full engine suite, do pass.
- **Browser end-to-end tests:** complete games are tested end to end at the Socket.IO level (two real clients, real server, real Redis). There is no Playwright suite that drives the web UI against a full stack yet.
- **Rules:** called pockets, three-foul loss and the re-rack option on an illegal break are not implemented (see above).
- **Linting:** no ESLint config was present in the original project and none has been added (`next lint` was removed in Next.js 16). Type-checking is clean in all packages.
- **Glicko-2:** the interface and data field are ready, but only Elo is implemented.
- **Optional LLM coaching** and post-match analysis are not implemented; gameplay AI is entirely computational, as specified.
