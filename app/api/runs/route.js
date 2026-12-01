import * as store from '../../../lib/store.js';
import { summarize } from '../../../lib/summary.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  const ids = await store.recentRunIds();
  const runs = (await Promise.all(ids.map((id) => store.getRun(id)))).filter(Boolean);
  return Response.json({ ok: true, storage: store.getStorageMode(), runs: runs.map(summarize) });
}
