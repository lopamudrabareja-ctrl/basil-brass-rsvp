import * as store from '../../../../../lib/store.js';
import { handleReply } from '../../../../../lib/engine.js';
import { parseReply } from '../../../../../lib/ai.js';
import { sendEmail } from '../../../../../lib/mailer.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req, { params }) {
  const { id } = await params;
  let body = {};
  try { body = await req.json(); } catch {}
  if (!String(body.text || '').trim()) return Response.json({ ok: false, errors: ['Reply text is empty.'] }, { status: 400 });
  const parsedEarly = await parseReply(String(body.text)); // slow AI call happens outside the lock
  try {
    return await store.withLock('tick', async () => {
      const run = await store.getRun(id);
      if (!run) return Response.json({ ok: false, errors: ['Run not found.'] }, { status: 404 });
      const guest = run.guests.find((g) => g.guest_id === body.guest_id);
      if (!guest) return Response.json({ ok: false, errors: ['Unknown guest_id.'] }, { status: 400 });
      const parsed = await handleReply(run, guest, String(body.text), Date.now(), { send: sendEmail, parse: async () => parsedEarly, now: () => Date.now() });
      await store.saveRun(run);
      return Response.json({ ok: true, parsed, ignored: parsed === null });
    });
  } catch (e) {
    return Response.json({ ok: false, errors: [String(e?.message || e)] }, { status: 503 });
  }
}
