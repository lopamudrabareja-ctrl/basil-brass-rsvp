import * as store from '../../../../lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(_req, { params }) {
  const { id } = await params;
  const run = await store.getRun(id);
  if (!run) return Response.json({ ok: false, errors: ['Run not found.'] }, { status: 404 });
  return Response.json({ ok: true, run });
}
