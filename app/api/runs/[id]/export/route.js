import * as store from '../../../../../lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export async function GET(_req, { params }) {
  const { id } = await params;
  const run = await store.getRun(id);
  if (!run) return Response.json({ ok: false, errors: ['Run not found.'] }, { status: 404 });
  const lines = new Map((run.report?.lines || []).map((l) => [l.guest_id, l]));
  const rows = [['guest_id', 'name', 'email', 'vip', 'status', 'seats', 'dietary'].join(',')];
  for (const g of run.guests) {
    const l = lines.get(g.guest_id);
    rows.push([g.guest_id, q(g.name), q(g.email), g.vip ? 'Yes' : 'No', l ? l.status : 'IN_PROGRESS', l ? l.count : '', q(g.dietary.map((d) => `${d.label}:${d.count}`).join('; '))].join(','));
  }
  return new Response(rows.join('\n') + '\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${run.id}.csv"` } });
}
