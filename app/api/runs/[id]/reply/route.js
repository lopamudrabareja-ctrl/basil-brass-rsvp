import * as store from '../../../../../lib/store.js';
import { handleReply } from '../../../../../lib/engine.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req, { params }) {
  const { id } = await params;
  let body = {};
  try { body = await req.json(); } catch {}
  if (!String(body.text || '').trim()) return Response.json({ ok: false, errors: ['Reply text is empty.'] }, { status: 400 });
  try {
    return await store.withLock('tick', async () => {
      const run = await store.getRun(id);
      if (!run) return Response.json({ ok: false, errors: ['Run not found.'] }, { status: 404 });
      const guest = run.guests.find((g) => g.guest_id === body.guest_id);
      if (!guest) return Response.json({ ok: false, errors: ['Unknown guest_id.'] }, { status: 400 });
      const parsed = await handleReply(run, guest, String(body.text), Date.now());
      await store.saveRun(run);
      return Response.json({ ok: true, parsed, ignored: parsed === null });
    });
  } catch (e) {
    return Response.json({ ok: false, errors: [String(e?.message || e)] }, { status: 503 });
  }
}
