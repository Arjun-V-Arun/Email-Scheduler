# ReachInbox Email Job Scheduler

A production-style email scheduler and dashboard. Users sign in with Google, upload a list of leads, and schedule an email campaign. The backend stores everything in Postgres, schedules each email as a BullMQ delayed job in Redis (no cron anywhere), enforces per-sender spacing and hourly limits that hold across any number of workers, sends through Ethereal SMTP, indexes every email in Elasticsearch, and posts to Slack when a sender hits its hourly limit.

| Layer | Stack |
| --- | --- |
| Backend | TypeScript, Express 5, BullMQ 5, ioredis, Drizzle ORM + PostgreSQL 16, Nodemailer (Ethereal), Elasticsearch 8, Bull Board, Zod, Pino |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, React Router |
| Infra | Docker Compose for Postgres, Redis (AOF on) and Elasticsearch |

## Live Demo

| | |
| --- | --- |
| Hosted app | https://reachinbox-scheduler-arjun.vercel.app |
| Bull Board (after login) | https://reachinbox-scheduler-arjun.vercel.app/admin/queues |
| Demo video | https://drive.google.com/file/d/1y8IJf7dh7oT4_GlIJydhdp96xOpc50VJ/view?usp=sharing |

Sign in with any Google account. Two Ethereal sender mailboxes are created for you on first login; every email you schedule is captured by Ethereal and never reaches a real inbox, so use any addresses you like (or upload [`samples/leads.csv`](samples/leads.csv)). Each sent email has an "Open in Ethereal" link on its detail page.

The frontend is on Vercel; the API, worker, Postgres, Redis and Elasticsearch run with Docker Compose on a single AWS EC2 VM behind Caddy (see [Deployment](#deployment)).

## Features Implemented

### Backend

| Requirement | Where | Notes |
| --- | --- | --- |
| Scheduling API | `POST /api/campaigns` (`routes/campaigns.routes.ts`, `services/campaigns.ts`) | Validates input, dedupes recipients, plans send times, writes rows, enqueues delayed jobs |
| Relational storage | `db/schema.ts`, `drizzle/` migrations | `users`, `senders`, `campaigns`, `emails`, `slack_integrations` |
| BullMQ delayed jobs, no cron | `queue/emailQueue.ts` | One delayed job per email, job id `email-<row uuid>` |
| Multiple senders over Ethereal SMTP | `services/senders.ts`, `services/mailer.ts` | Each user gets Ethereal mailboxes on first login, can add more; pooled transport per sender |
| Persistence across restarts | Redis AOF + `services/reconciler.ts` | Delayed jobs live in Redis; on boot the worker re-creates any job missing from Redis using Postgres |
| Idempotency, no duplicate sends | `services/emailStore.ts` (`claimEmail`), deterministic job ids, `Idempotency-Key` | Six layers, see [Idempotency](#idempotency-no-double-sends) |
| Configurable worker concurrency | `WORKER_CONCURRENCY`, `worker.ts` | Safe in parallel: all shared state is in Redis or Postgres |
| Minimum delay between sends | `MIN_DELAY_BETWEEN_SENDS_MS` (default 2 s), `rateLimiter.reserveSenderSlot` | Per sender, enforced with a Redis Lua slot reservation |
| Hourly rate limit | `MAX_EMAILS_PER_HOUR_PER_SENDER`, `MAX_EMAILS_PER_HOUR_GLOBAL`, campaign "Hourly limit" | Atomic Redis Lua counters keyed by window and scope |
| Over the limit: delay, never drop | `workers/emailProcessor.ts` | Job moves to the start of the next window, order preserved |
| Slack alert on limit hit | `services/slack.ts`, `routes/slack.routes.ts` | Real OAuth v2 install, one message per sender per window, connect/disconnect without redeploy |
| Elasticsearch search | `services/search.ts` | Indexed on schedule and on every status change; search-as-you-type over recipient, subject and body |
| Live BullMQ dashboard | Bull Board at `/admin/queues` | Behind the same login as the app |
| Behaviour under load | Planner + runtime limiter, `npm run simulate:load` | See [Behaviour Under Load](#behaviour-under-load) |

### Frontend

| Requirement | Where |
| --- | --- |
| Real Google OAuth login, redirect to dashboard | `pages/LoginPage.tsx`, backend `routes/auth.routes.ts` |
| Header with name, email, avatar and logout | `components/layout/Header.tsx`, `UserMenu.tsx` |
| Scheduled and Sent tabs with counts | `components/layout/Sidebar.tsx`, `pages/EmailsPage.tsx` |
| Compose: subject, body, CSV/TXT upload with detected count, start time, delay, hourly limit | `pages/ComposePage.tsx`, `components/compose/*` |
| Scheduled table (email, subject, scheduled time, status) | `components/emails/EmailTable.tsx` |
| Sent table (email, subject, sent time, sent/failed) | same component, `tab="sent"` |
| Loading skeletons, empty states, error states, toasts | `components/ui/*`, `EmailsPage.tsx` |
| Search bar backed by Elasticsearch | `components/layout/Header.tsx` (`?q=`) |
| Connect Slack, send test, disconnect | `components/sidebar/SlackCard.tsx` |
| Live sending-limit usage per sender | `components/sidebar/SendingLimits.tsx` |
| Email detail with "Open in Ethereal" preview link | `pages/EmailDetailPage.tsx` |

Reusable components (`Button`, `Field`/`Input`/`Select`/`Textarea`, `Modal`, `Card`, `Skeleton`, `StatusBadge`, `Avatar`, `EmptyState`), typed API layer (`api/types.ts`, `api/hooks.ts`), and lists that refresh every 5 seconds so emails visibly move from Scheduled to Sent.

## Quick Start

Prerequisites: Node.js 20+ and Docker.

```bash
# 1. Infrastructure
docker compose up -d            # Postgres :5432, Redis :6379, Elasticsearch :9200

# 2. Backend (API on :4000, worker, HTTPS listener on :4443 for the Slack callback)
cd backend
cp .env.example .env            # fill in GOOGLE_* (required), SLACK_* (for alerts), JWT_SECRET
npm install
npm run dev                     # runs migrations, then starts the API and the worker together

# 3. Frontend (http://localhost:5173)
cd ../frontend
npm install
npm run dev
```

Open http://localhost:5173 and sign in with Google. Two Ethereal senders are created for you on first login.

Useful scripts (backend):

| Command | What it does |
| --- | --- |
| `npm run dev:api` / `npm run dev:worker` | Run the API or a worker on its own (start several workers to scale out) |
| `npm run db:migrate` | Apply migrations |
| `npm test` | Planner tests + rate-limiter tests against Redis (500 concurrent callers) |
| `npm run simulate:load -- --count 1000 --hourly 200 [--dry-run]` | Schedule (or just plan) 1000 emails at once |
| `npm run es:reindex [-- --fresh]` | Rebuild the Elasticsearch index from Postgres |
| `npm run build && npm run start:api` / `start:worker` | Production build |

## Configuration

### Google OAuth

1. Google Cloud Console > APIs & Services > OAuth consent screen: choose External, keep it in Testing and add your Google account as a test user.
2. Credentials > Create credentials > OAuth client ID > Web application.
3. Authorized redirect URI: `http://localhost:4000/api/auth/google/callback`.
4. Put the client id and secret in `backend/.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

The flow is a standard authorization-code flow: the backend redirects to Google with a random `state` (also stored in an httpOnly cookie), exchanges the code, verifies the signed ID token with `google-auth-library`, upserts the user and sets a 7-day JWT session in an httpOnly cookie.

### Ethereal Email

No setup needed. On first login the backend calls the Ethereal API to create `ETHEREAL_SENDERS_PER_USER` separate mailboxes for the user and stores their SMTP credentials; "Add sender" in the compose screen creates another one. The API is called directly rather than through `nodemailer.createTestAccount()`, because that helper caches the first account per process and would give every sender the same mailbox. Every sent email stores its Ethereal preview URL, shown as "Open in Ethereal" on the email detail page.

To use accounts you created yourself at https://ethereal.email, set `ETHEREAL_ACCOUNTS=user1@ethereal.email:pass1;user2@ethereal.email:pass2`.

### Slack

Slack only accepts `https://` redirect URLs, including for localhost. The API therefore also listens on `HTTPS_PORT` (4443) with a self-signed certificate that it generates once into `backend/.certs/`.

1. https://api.slack.com/apps > Create New App > From scratch, pick your workspace.
2. Features > Incoming Webhooks: switch On (no need to add a webhook by hand).
3. OAuth & Permissions > Redirect URLs: add `https://localhost:4443/api/slack/callback` and save. Under Scopes > Bot Token Scopes, make sure `incoming-webhook` is listed.
4. Basic Information: copy Client ID and Client Secret into `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET`. Keep `SLACK_REDIRECT_URI=https://localhost:4443/api/slack/callback` and `HTTPS_PORT=4443`.
5. Restart the backend, open https://localhost:4443/api/health once and accept the certificate warning, then click **Connect Slack** in the dashboard and pick a channel.

Alternative to the self-signed certificate: run a tunnel (`cloudflared tunnel --url http://localhost:4000` or ngrok) and use `https://<tunnel-host>/api/slack/callback` as the redirect URL.

### Environment Variables

All variables are documented in [`backend/.env.example`](backend/.env.example). The ones that shape scheduling behaviour:

| Variable | Default | Meaning |
| --- | --- | --- |
| `WORKER_CONCURRENCY` | 5 | Jobs processed in parallel per worker process |
| `MIN_DELAY_BETWEEN_SENDS_MS` | 2000 | Minimum gap between two sends from the same sender |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | 200 | Hourly cap per sender |
| `MAX_EMAILS_PER_HOUR_GLOBAL` | 0 (off) | Hourly cap across all senders |
| `RATE_LIMIT_WINDOW_SECONDS` | 3600 | Window length; lower it (e.g. 60) only to demonstrate rollover quickly |
| `QUEUE_LIMITER_MAX` / `QUEUE_LIMITER_DURATION_MS` | 10 / 1000 | Provider-wide throughput cap (BullMQ limiter) |
| `JOB_ATTEMPTS` | 3 | SMTP attempts with exponential backoff from 5 s |

## Architecture

```mermaid
flowchart LR
  UI[React dashboard] -- /api via Vite proxy --> API[Express API]
  API -- 1. rows in one transaction --> PG[(Postgres<br/>source of truth)]
  API -- 2. delayed jobs, id email-uuid --> R[(Redis<br/>BullMQ + counters)]
  API -- 3. index --> ES[(Elasticsearch)]
  R -- job due --> W1[Worker 1..N]
  W1 -- claim / mark sent --> PG
  W1 -- Lua: hourly counters, sender slots --> R
  W1 -- SMTP --> ETH[Ethereal]
  W1 -- limit reached --> SL[Slack webhook]
  W1 -- status change --> ES
  API -- /admin/queues --> BB[Bull Board]
```

### How Scheduling Works

1. **Plan.** `POST /api/campaigns` receives subject, body, recipients, start time, delay between emails and hourly limit. The planner (`services/planner.ts`) assigns each recipient a send time: consecutive emails are `max(delay, MIN_DELAY_BETWEEN_SENDS_MS)` apart and at most `min(campaign limit, sender limit, global limit)` land in one clock-aligned hour; the overflow starts at the next hour, in order. The dashboard therefore shows realistic scheduled times.
2. **Persist, then enqueue.** The campaign and one `emails` row per recipient are inserted in a single transaction (1000 rows per statement). After commit, `queue.addBulk` adds one delayed job per row (chunks of 500) with `delay = sendAt - now` and the deterministic id `email-<row uuid>`. The rows are also bulk-indexed in Elasticsearch.
3. **Fire.** BullMQ keeps delayed jobs in a Redis sorted set and promotes each one when its time comes. That is the only timer in the system: no cron, no polling loop.
4. **Send.** A worker runs `processEmailJob`:
   1. **Claim** the row with a compare-and-set `UPDATE ... WHERE status IN ('scheduled','throttled') OR (status = 'sending' AND lease expired) RETURNING`. `sent` and `failed` rows can never be claimed again.
   2. **Hourly limits**: one Lua call checks the global, sender and campaign counters and increments them only if all are below their limits.
   3. **Spacing**: reserve the sender's next free slot in Redis and wait for it.
   4. **SMTP send**, then mark the row `sent` with the message id and Ethereal preview URL, and re-index it.
   5. On SMTP errors the row is released for BullMQ's retry (exponential backoff); after the last attempt it is marked `failed`.

### Persistence and Restarts

* **Postgres is the source of truth, Redis holds the timers.** Redis runs with AOF (`appendfsync everysec`) and `noeviction` (what BullMQ requires), so delayed jobs survive a Redis restart too.
* **API or worker restart:** nothing is lost and nothing restarts from scratch. Delayed jobs stay in Redis with their original timestamps; a worker that comes back simply continues. A job that was mid-flight when a worker died is detected by BullMQ's stalled-job check (60 s lock) and retried; the claim lease protects that retry from double sending.
* **Startup reconciler** (`services/reconciler.ts`): when a worker boots it pages through every unfinished row and checks its job. Missing jobs (Redis wiped, crash between DB commit and enqueue, completed jobs already pruned) are re-added with their remaining delay; past-due ones go out immediately. Because job ids are deterministic, this is safe to run any number of times, and a Redis lock keeps two workers from doing it at once.
* **Graceful shutdown:** on SIGINT/SIGTERM the worker stops taking jobs, waits for in-flight sends, then closes connections.

Verified scenarios (reproduce with two campaigns and `kill -9` on the worker): emails scheduled before a hard kill were sent at their planned times after the restart, with no duplicates; after `redis-cli FLUSHALL` the reconciler rebuilt the delayed jobs from Postgres and they fired at their original times.

### Idempotency (No Double Sends)

1. **API:** the frontend sends an `Idempotency-Key` per compose session; a repeated request (double click, retry) returns the original campaign (`campaigns_user_idem_uq` unique index).
2. **Recipients:** deduplicated in the client and the server, plus a unique index on `(campaign_id, to_email)`.
3. **Jobs:** one job id per email row; BullMQ ignores an `add` whose id already exists.
4. **Claim:** the compare-and-set above means only one worker can own a row, and finished rows are never reclaimed.
5. **Lease:** a row in `sending` belongs to its worker for 2 minutes. A duplicate attempt during that time is pushed back until the lease expires instead of sending.
6. **Stable Message-ID** derived from the row id (`<uuid@reachinbox-scheduler.local>`), so even a resend could be detected downstream.

The one unavoidable gap with any SMTP system is a crash after the SMTP server accepted the message but before the row was marked `sent`; the system is at-least-once in that narrow window and exactly-once everywhere else.

### Rate Limiting and Concurrency

**Concurrency.** Each worker process runs `WORKER_CONCURRENCY` jobs in parallel. You can run several worker processes or machines; correctness does not depend on how many there are, because nothing is counted in memory.

**Hourly limits (Redis Lua, safe across instances).** Counters live at `rl:<window>:<scope>:<id>`, where `window = floor(now / 3600 s)` and scope is `global`, `sender` or `campaign`. One Lua script reads every counter, and only if all are below their limits increments them all (with a TTL of two windows). Because Redis runs the script atomically, 500 concurrent callers against a limit of 50 let exactly 50 through (`test/rateLimiter.test.ts`).

* Sender limit: `MAX_EMAILS_PER_HOUR_PER_SENDER` (required by the brief, per sender).
* Campaign limit: the "Hourly limit" field in the compose form.
* Global limit: `MAX_EMAILS_PER_HOUR_GLOBAL` (optional).

**When a limit is reached** the job is not failed and not dropped. The worker marks the row `throttled` with its new time, calls `job.moveToDelayed(nextWindowStart)` and throws BullMQ's `DelayedError`, which does not consume a retry attempt. BullMQ keeps insertion order for jobs delayed to the same timestamp (it encodes a sequence into the delayed-set score, up to 4096 jobs per millisecond), so throttled emails go out in their original order when the next window opens.

**Minimum delay between sends.** Per sender, a second Lua script hands out send slots: `slot = max(now, lastSlot + MIN_DELAY_BETWEEN_SENDS_MS)`. Each worker gets a distinct slot and sleeps until it, so parallel workers sending from one sender stay at least 2 s apart (the gap is measured between send starts), while different senders send in parallel. The campaign's own "delay between emails" is already built into the planned send times. On top of that, BullMQ's Redis-backed limiter (`QUEUE_LIMITER_MAX` per `QUEUE_LIMITER_DURATION_MS`) caps total provider throughput.

**Slack alert.** When a send uses the last slot of a sender's (or the global) window, or a job is deferred by one, the worker posts to the user's Slack webhook. A Redis `SET NX` per sender and window makes it exactly one message even if 1000 jobs hit the limit. The integration is read from Postgres on every event, so connecting or disconnecting takes effect immediately; with no Slack connected the alert is skipped quietly; if Slack reports the webhook as revoked, the integration is removed. Campaign limits do not alert, because hitting them is the planned pacing.

### Behaviour Under Load

With 1000 emails scheduled for the same moment, a 200/hour sender limit and a 2 s gap:

```
$ npm run simulate:load -- --count 1000 --hourly 200 --dry-run
1000 emails, campaign limit 200/window, effective 200/window, window 3600s, min gap 2000ms
┌─────────┬────────────────────────────┬────────┐
│ (index) │ windowStart                │ emails │
├─────────┼────────────────────────────┼────────┤
│ 0       │ '2026-11-19T14:00:00.000Z' │ 200    │
│ 1       │ '2026-11-19T15:00:00.000Z' │ 200    │
│ 2       │ '2026-11-19T16:00:00.000Z' │ 200    │
│ 3       │ '2026-11-19T17:00:00.000Z' │ 200    │
│ 4       │ '2026-11-19T18:00:00.000Z' │ 200    │
└─────────┴────────────────────────────┴────────┘
```

* Scheduling is a handful of bulk statements and bulk `addBulk` calls, not 1000 round trips.
* Each hour drains in about 400 s (200 x 2 s) per sender; more senders run in parallel.
* If a second campaign uses the same sender in the same hour, the planner could not know about it, so the runtime counters catch it: once the sender reaches 200, the remaining jobs move to the next hour in order and one Slack alert is sent.
* Idle cost is small: a delayed job is one sorted-set entry plus a hash in Redis.

### Search (Elasticsearch)

Index `emails` with `search_as_you_type` on recipient and subject, `text` on body and keyword filters on user and status. Documents are written when a campaign is scheduled and every time an email changes state (throttled, sent, failed). The dashboard search box queries `GET /api/emails?q=...` with a `bool_prefix` multi-match filtered to the signed-in user and the active tab; results keep Elasticsearch's relevance order and take their live status from Postgres. If Elasticsearch is down, scheduling and sending are unaffected and search falls back to Postgres `ILIKE` (the UI labels which engine answered). `npm run es:reindex` rebuilds the index from Postgres.

## Deployment

Vercel can serve the React app but not the backend: BullMQ needs an always-running worker, and Ethereal needs outbound SMTP on port 587, which many free PaaS tiers block (Railway Free/Trial/Hobby, Render free). The backend therefore runs on a small VM, here AWS EC2 (EC2 restricts only port 25, so submission on 587 works). Any Linux VM with Docker works the same way.

```
Browser --> https://<project>.vercel.app  (static React build)
               |  /api/*, /admin/*  (Vercel rewrites = same-origin proxy, so session cookies stay first-party)
               v
            https://<vm-ip>.sslip.io  (Caddy, automatic HTTPS) --> api, worker, postgres, redis, [elasticsearch]
```

### 1. Backend on a VM

1. Launch the VM: AWS Console > EC2 (region ap-south-1, Mumbai) > Launch instance.
   * AMI: Ubuntu Server 24.04 LTS.
   * Instance type: `m7i-flex.large` (2 vCPU, 8 GB, free-tier eligible on accounts created after 15 July 2025) runs everything including Elasticsearch. On a smaller type such as `t3.small`, host Elasticsearch on Elastic Cloud instead and add the swap file below.
   * Security group: allow SSH, HTTP and HTTPS from anywhere. Storage: 30 GB gp3.
   * After launch, EC2 > Elastic IPs > Allocate, then Associate it with the instance so the address (and hostname) never changes.
2. Connect (EC2 > Instances > Connect > EC2 Instance Connect opens a browser terminal), then:

   ```bash
   # small instances only: add swap so the image build fits in memory
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile

   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER && newgrp docker

   git clone https://github.com/<you>/<repo>.git app && cd app   # private repo: use a fine-grained token as the password
   cp .env.prod.example .env            # API_DOMAIN=<ip-with-dashes>.sslip.io, POSTGRES_PASSWORD, optional Elastic Cloud
   cp backend/.env.example backend/.env # see the values below
   ```

3. In `backend/.env` set, with `<project>` being your Vercel project name:

   ```
   FRONTEND_URL=https://<project>.vercel.app
   GOOGLE_REDIRECT_URI=https://<project>.vercel.app/api/auth/google/callback
   SLACK_REDIRECT_URI=https://<project>.vercel.app/api/slack/callback
   JWT_SECRET=<long random string>
   GOOGLE_CLIENT_ID=...   GOOGLE_CLIENT_SECRET=...   SLACK_CLIENT_ID=...   SLACK_CLIENT_SECRET=...
   ```

   Database, Redis, `NODE_ENV` and `HTTPS_PORT` are set by `docker-compose.prod.yml`.

4. Start it:

   ```bash
   docker compose -f docker-compose.prod.yml --profile search up -d --build   # drop --profile search when using Elastic Cloud
   docker compose -f docker-compose.prod.yml logs -f api worker
   curl https://<ip-with-dashes>.sslip.io/api/health
   ```

   Redeploy after a push: `git pull && docker compose -f docker-compose.prod.yml --profile search up -d --build`.

### 2. Frontend on Vercel

1. In `frontend/vercel.json` replace `YOUR_API_DOMAIN` with the VM hostname (e.g. `34-123-45-67.sslip.io`) and push.
2. Vercel > Add New Project > import the repo > Root Directory `frontend` (Vite is detected) > project name `<project>` > Deploy.

### 3. OAuth Redirects

* Google Cloud console > Google Auth Platform > Clients > your OAuth client: add `https://<project>.vercel.app/api/auth/google/callback` (keep the localhost one). No billing account is needed for OAuth.
* To let any Google account sign in, publish the app (Audience > Publish app). Google first asks for the Branding page to be complete: application home page `https://<project>.vercel.app`, privacy policy `https://<project>.vercel.app/privacy.html` (served from `frontend/public/privacy.html`), and `<project>.vercel.app` under Authorized domains. Leave the logo empty: uploading one requires a Google review. Only the basic `openid email profile` scopes are requested, so no verification is needed.
* Slack app > OAuth & Permissions: add `https://<project>.vercel.app/api/slack/callback`. To let other workspaces connect, enable Manage Distribution > Activate Public Distribution.

## API Reference

All endpoints except auth callbacks and health require the session cookie (or `Authorization: Bearer <session jwt>`).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/auth/google` | Start Google OAuth |
| GET | `/api/auth/google/callback` | OAuth callback, sets session, redirects to the dashboard |
| GET | `/api/auth/me` | Current user |
| POST | `/api/auth/logout` | Clear session |
| POST | `/api/campaigns` | Schedule emails. Body: `senderId, subject, body, recipients[], startAt?, delayBetweenSeconds, hourlyLimit`. Header: `Idempotency-Key` |
| GET | `/api/emails?tab=scheduled\|sent&page&pageSize&q` | List or search emails |
| GET | `/api/emails/counts` | Tab counts |
| GET | `/api/emails/:id` | Email detail |
| GET / POST | `/api/senders` | List senders (provisions on first call) / create an Ethereal sender |
| GET | `/api/config` | Limits, current window, per-sender usage, queue counts |
| GET | `/api/slack/status` | Slack connection state |
| GET | `/api/slack/connect` | Start Slack OAuth |
| GET | `/api/slack/callback` | Slack OAuth callback (HTTPS) |
| POST | `/api/slack/test` | Send a test message |
| DELETE | `/api/slack` | Disconnect |
| GET | `/api/health` | Postgres, Redis and Elasticsearch status |
| GET | `/admin/queues` | Bull Board |

Example with curl:

```bash
curl -X POST http://localhost:4000/api/campaigns \
  -H "Cookie: rs_session=<value from the browser>" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-1" \
  -d '{"senderId":"<id from GET /api/senders>","subject":"Hello","body":"Hi there",
       "recipients":["a@example.com","b@example.com"],"startAt":"2026-11-20T10:00:00+05:30",
       "delayBetweenSeconds":5,"hourlyLimit":50}'
```

## Project Structure

```
backend/
  src/
    config/env.ts            validated configuration (zod)
    db/                      Drizzle schema, client, migrator
    queue/emailQueue.ts      BullMQ queue, deterministic job ids, bulk enqueue
    workers/emailProcessor.ts  claim > limits > spacing > send pipeline
    services/
      planner.ts             send-time planning (pure, unit tested)
      rateLimiter.ts         Redis Lua: hourly counters, sender slots
      campaigns.ts           scheduling use case
      emailStore.ts          claim/lease and status transitions
      reconciler.ts          startup recovery from Postgres
      search.ts              Elasticsearch index and queries
      slack.ts               OAuth exchange, alerts
      senders.ts, mailer.ts  Ethereal accounts and SMTP
    routes/                  HTTP layer
    server.ts, worker.ts     entry points (run separately, scale workers independently)
  scripts/                   simulate-load, reindex
  test/                      vitest
frontend/
  src/
    api/                     typed client, types, React Query hooks
    components/ui/           Button, Field, Modal, Card, StatusBadge, ...
    components/{layout,emails,compose,sidebar}/
    pages/                   Login, Emails (both tabs), Compose, EmailDetail
samples/leads.csv            example upload
docker-compose.yml           local infrastructure
docker-compose.prod.yml      full stack for a VM (+ deploy/Caddyfile, .env.prod.example)
frontend/vercel.json         Vercel rewrites to the API
frontend/public/privacy.html privacy policy page (needed to publish the Google OAuth app)
```

## Assumptions, Shortcuts and Trade-offs

* **Clock-aligned hour windows** (14:00 to 15:00) rather than a sliding window: simple, cheap and easy to explain, at the cost of allowing up to 2x the limit across a boundary (e.g. 200 at 14:59 and 200 at 15:00). A sliding-window log in a sorted set would remove that.
* **Throttled jobs are released at the start of the next window** and compete with jobs planned for that window. The planner avoids this for a single campaign; it only happens when campaigns share a sender.
* **Counters count attempts, not successes:** a failed SMTP attempt still uses a slot, like most providers count it.
* **At-least-once in one narrow window** (see Idempotency); exactly-once delivery over SMTP is not possible.
* **Worker clocks** are assumed to be NTP-synced, since window indexes come from the worker's clock.
* **Sender spacing** is measured between send starts; receiver-side timestamps can differ slightly with network latency.
* **SMTP credentials** for Ethereal senders are stored in plain text, which is fine for throwaway test inboxes; production would encrypt them (KMS) and use real provider credentials.
* **Email body is plain text** (rendered with line breaks in the HTML part). No rich-text editor, attachments or merge tags.
* **Sessions** are 7-day JWTs in an httpOnly cookie, without refresh tokens or server-side revocation.
* **Elasticsearch is best-effort**; Postgres stays the source of truth and search falls back to it.
* **Local Slack callback** uses a self-signed HTTPS listener because Slack rejects `http://` redirect URLs.
* **Single Redis node**; production would use Redis with replication (Sentinel or a managed service).
* **Hosting** is one VM with Docker Compose (cheap and SMTP-friendly) rather than managed services; the API and worker images are identical, so the worker can be scaled with `docker compose up --scale worker=3`.
