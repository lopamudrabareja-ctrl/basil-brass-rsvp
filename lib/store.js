// Persistent storage: Upstash Redis (Vercel KV) when configured, otherwise in-memory (local dev / tests).
import { Redis } from '@upstash/redis';

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

let redis = null;
if (url && token) redis = new Redis({ url, token });

const mem = globalThis.__bbMem || (globalThis.__bbMem = { runs: new Map(), active: new Set(), all: [], locks: new Map() });

export const storageMode = redis ? 'redis' : 'memory';

export async function saveRun(run) {
  if (redis) await redis.set(`run:${run.id}`, JSON.stringify(run));
  else mem.runs.set(run.id, JSON.parse(JSON.stringify(run)));
}

export async function getRun(id) {
  if (redis) {
    const v = await redis.get(`run:${id}`);
    if (!v) return null;
    return typeof v === 'string' ? JSON.parse(v) : v;
  }
  const v = mem.runs.get(id);
  return v ? JSON.parse(JSON.stringify(v)) : null;
}

export async function addRun(run) {
  await saveRun(run);
  if (redis) {
    await redis.sadd('runs:active', run.id);
    await redis.lpush('runs:all', run.id);
    await redis.ltrim('runs:all', 0, 49);
  } else {
    mem.active.add(run.id);
    mem.all.unshift(run.id);
    mem.all = mem.all.slice(0, 50);
  }
}

export async function markInactive(id) {
  if (redis) await redis.srem('runs:active', id);
  else mem.active.delete(id);
}

export async function activeRunIds() {
  if (redis) return (await redis.smembers('runs:active')) || [];
  return [...mem.active];
}

export async function recentRunIds() {
  if (redis) return (await redis.lrange('runs:all', 0, 49)) || [];
  return [...mem.all];
}

// Simple lock so two overlapping ticks never double-send emails.
export async function acquireLock(name, seconds = 55) {
  const key = `lock:${name}`;
  if (redis) {
    const r = await redis.set(key, Date.now(), { nx: true, ex: seconds });
    return r === 'OK';
  }
  const until = mem.locks.get(key);
  if (until && until > Date.now()) return false;
  mem.locks.set(key, Date.now() + seconds * 1000);
  return true;
}

export async function releaseLock(name) {
  const key = `lock:${name}`;
  if (redis) await redis.del(key);
  else mem.locks.delete(key);
}

// Run fn while holding the named lock (waits up to waitMs). Used so manual actions never race the scheduler.
export async function withLock(name, fn, waitMs = 40000) {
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
