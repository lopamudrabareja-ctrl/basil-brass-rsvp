// Persistent storage. Preference order: Neon Postgres -> Upstash Redis -> in-memory (local dev / tests).
// If Neon is configured but unreachable, the app logs the problem and falls back so it never crashes.
import { neon } from '@neondatabase/serverless';
import { Redis } from '@upstash/redis';

const pgUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const rUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const rToken = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const sql = pgUrl ? neon(pgUrl) : null;
const redis = rUrl && rToken ? new Redis({ url: rUrl, token: rToken }) : null;
const mem = globalThis.__bbMem || (globalThis.__bbMem = { runs: new Map(), active: new Set(), all: [], locks: new Map() });

let mode = sql ? 'neon' : redis ? 'redis' : 'memory';
let ready = null;
export const getStorageMode = () => mode;

async function init() {
  if (mode !== 'neon') return;
  if (!ready) {
    ready = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS rsvp_runs (id text PRIMARY KEY, event_id text NOT NULL, status text NOT NULL, active boolean NOT NULL DEFAULT true, created_at bigint NOT NULL, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;
      await sql`CREATE INDEX IF NOT EXISTS rsvp_runs_active_idx ON rsvp_runs (active) WHERE active`;
      await sql`CREATE INDEX IF NOT EXISTS rsvp_runs_created_idx ON rsvp_runs (created_at DESC)`;
      await sql`CREATE TABLE IF NOT EXISTS rsvp_locks (name text PRIMARY KEY, expires_at timestamptz NOT NULL)`;
    })().catch((e) => {
      console.error('Neon unavailable, falling back:', e?.message || e);
      mode = redis ? 'redis' : 'memory';
    });
  }
  await ready;
}

const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

export async function saveRun(run) {
  await init();
  if (mode === 'neon') {
    await sql`INSERT INTO rsvp_runs (id, event_id, status, created_at, data) VALUES (${run.id}, ${run.event.event_id}, ${run.status}, ${run.createdAt}, ${JSON.stringify(run)}::jsonb)
      ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = now()`;
  } else if (mode === 'redis') await redis.set(`run:${run.id}`, JSON.stringify(run));
  else mem.runs.set(run.id, JSON.parse(JSON.stringify(run)));
}

export async function getRun(id) {
  await init();
  if (mode === 'neon') {
    const rows = await sql`SELECT data FROM rsvp_runs WHERE id = ${id}`;
    return rows[0] ? parse(rows[0].data) : null;
  }
  if (mode === 'redis') {
    const v = await redis.get(`run:${id}`);
    return v ? parse(v) : null;
  }
  const v = mem.runs.get(id);
  return v ? JSON.parse(JSON.stringify(v)) : null;
}

export async function addRun(run) {
  await saveRun(run); // saveRun inserts with active = true by default
  if (mode === 'redis') {
    await redis.sadd('runs:active', run.id);
    await redis.lpush('runs:all', run.id);
    await redis.ltrim('runs:all', 0, 49);
  } else if (mode === 'memory') {
    mem.active.add(run.id);
    mem.all.unshift(run.id);
    mem.all = mem.all.slice(0, 50);
  }
}

export async function markInactive(id) {
  await init();
  if (mode === 'neon') await sql`UPDATE rsvp_runs SET active = false WHERE id = ${id}`;
  else if (mode === 'redis') await redis.srem('runs:active', id);
  else mem.active.delete(id);
}

export async function activeRunIds() {
  await init();
  if (mode === 'neon') return (await sql`SELECT id FROM rsvp_runs WHERE active ORDER BY created_at`).map((r) => r.id);
  if (mode === 'redis') return (await redis.smembers('runs:active')) || [];
  return [...mem.active];
}

export async function recentRunIds() {
  await init();
  if (mode === 'neon') return (await sql`SELECT id FROM rsvp_runs ORDER BY created_at DESC LIMIT 50`).map((r) => r.id);
  if (mode === 'redis') return (await redis.lrange('runs:all', 0, 49)) || [];
  return [...mem.all];
}

// Expiring lock so two overlapping ticks never double-send emails.
export async function acquireLock(name, seconds = 55) {
  await init();
  if (mode === 'neon') {
    const rows = await sql`INSERT INTO rsvp_locks (name, expires_at) VALUES (${name}, now() + (${seconds}::int * interval '1 second'))
      ON CONFLICT (name) DO UPDATE SET expires_at = EXCLUDED.expires_at WHERE rsvp_locks.expires_at < now() RETURNING name`;
    return rows.length > 0;
  }
  const key = `lock:${name}`;
  if (mode === 'redis') return (await redis.set(key, Date.now(), { nx: true, ex: seconds })) === 'OK';
  const until = mem.locks.get(key);
  if (until && until > Date.now()) return false;
  mem.locks.set(key, Date.now() + seconds * 1000);
  return true;
}

export async function releaseLock(name) {
  await init();
  if (mode === 'neon') await sql`DELETE FROM rsvp_locks WHERE name = ${name}`;
  else if (mode === 'redis') await redis.del(`lock:${name}`);
  else mem.locks.delete(`lock:${name}`);
}

// Run fn while holding the named lock (waits up to waitMs). Used so manual actions never race the scheduler.
export async function withLock(name, fn, waitMs = 50000) {
  const start = Date.now();
  while (!(await acquireLock(name))) {
    if (Date.now() - start > waitMs) throw new Error('Server busy, please retry');
    await new Promise((r) => setTimeout(r, 500));
  }
  try {
    return await fn();
  } finally {
    await releaseLock(name);
  }
}
