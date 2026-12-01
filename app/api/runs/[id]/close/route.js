import * as store from '../../../../../lib/store.js';
import { finalize } from '../../../../../lib/engine.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(_req, { params }) {
  const { id } = await params;
  try {
    return await store.withLock('tick', async () => {
      const run = await store.getRun(id);
      if (!run) return Response.json({ ok: false, errors: ['Run not found.'] }, { status: 404 });
      if (run.status === 'open') {
        await finalize(run);
        await store.saveRun(run);
        await store.markInactive(run.id);
      }
      return Response.json({ ok: true, status: run.status, report: run.report });
    });
  } catch (e) {
    return Response.json({ ok: false, errors: [String(e?.message || e)] }, { status: 503 });
  }
}
