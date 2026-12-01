import * as store from '../../../../../lib/store.js';
import { adjustSeat } from '../../../../../lib/engine.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req, { params }) {
  const { id } = await params;
  let body = {};
  try { body = await req.json(); } catch {}
  try {
    return await store.withLock('tick', async () => {
      const run = await store.getRun(id);
      if (!run) return Response.json({ ok: false, errors: ['Run not found.'] }, { status: 404 });
      const r = await adjustSeat(run, String(body.guest_id || ''), String(body.action || ''));
      if (!r.ok) return Response.json({ ok: false, errors: [r.error] }, { status: 400 });
      await store.saveRun(run);
      return Response.json(r);
    });
  } catch (e) {
    return Response.json({ ok: false, errors: [String(e?.message || e)] }, { status: 503 });
  }
}
