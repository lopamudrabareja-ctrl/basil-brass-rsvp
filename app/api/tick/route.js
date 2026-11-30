import { tickAll } from '../../../lib/engine.js';
import { processInbox } from '../../../lib/inbox.js';
import { acquireLock, releaseLock } from '../../../lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function handle() {
  let locked = false;
  try {
    locked = await acquireLock('tick');
    if (!locked) return Response.json({ ok: true, skipped: 'another tick is running' });
    const summary = await tickAll({ processInbox });
    return Response.json({ ok: true, ...summary });
  } catch (e) {
    return Response.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  } finally {
    if (locked) await releaseLock('tick').catch(() => {});
  }
}
export const GET = handle;
export const POST = handle;
