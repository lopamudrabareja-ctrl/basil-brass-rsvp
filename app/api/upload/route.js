import { parseRoster } from '../../../lib/validate.js';
import { createRun, reportInvalidFile } from '../../../lib/engine.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  return Response.json({ usage: 'POST a multipart/form-data request with one .xlsx file (any field name). Sheets: Guests, Event.' });
}

export async function POST(req) {
  try {
    let file = null;
    try {
      const form = await req.formData();
      for (const [, v] of form.entries()) {
        if (v && typeof v === 'object' && typeof v.arrayBuffer === 'function') { file = v; break; }
      }
    } catch {
      return Response.json({ ok: false, errors: ['No file received. Send the .xlsx as multipart/form-data.'] }, { status: 400 });
    }
    if (!file) return Response.json({ ok: false, errors: ['No file received. Attach an .xlsx file.'] }, { status: 400 });
    const buf = Buffer.from(await file.arrayBuffer());
    if (!buf.length) return Response.json({ ok: false, errors: ['The uploaded file is empty.'] }, { status: 400 });

    const parsed = parseRoster(buf);
    if (!parsed.ok) {
      let notified = { emailed: false };
      try { notified = await reportInvalidFile(parsed); } catch {}
      return Response.json({ ok: false, errors: parsed.errors, warnings: parsed.warnings, host_notified: notified.emailed }, { status: 400 });
    }
    const run = await createRun(parsed);
    const sent = run.log.filter((l) => l.kind === 'invite');
    return Response.json({
      ok: true,
      run_id: run.id,
      event_id: run.event.event_id,
      guests: run.guests.length,
      invites_sent: sent.filter((l) => l.ok).length,
      invites_failed: sent.filter((l) => !l.ok).length,
      close_at: new Date(run.closeAt).toISOString(),
      warnings: parsed.warnings,
    });
  } catch (e) {
    return Response.json({ ok: false, errors: [`Unexpected error: ${e?.message || e}`] }, { status: 500 });
  }
}
