// The RSVP workflow: invites -> replies -> reminders/clarifications -> close -> seat allocation -> host report.
import { sendEmail } from './mailer.js';
import { parseReply } from './ai.js';
import * as store from './store.js';
import * as tpl from './templates.js';

// What a guest whose reply stays unclear after the clarifying email is reported as.
export const UNCLEAR_FINAL_STATUS = 'DECLINED';

const defaultDeps = { send: sendEmail, parse: parseReply, now: () => Date.now() };

const normId = (v) => String(v || '').trim().replace(/^<|>$/g, '').toLowerCase();

function log(run, entry) {
  run.log.push({ at: entry.at || Date.now(), ...entry });
  if (run.log.length > 800) run.log = run.log.slice(-800);
}

async function mail(run, deps, { to, subject, text, kind, guest_id }) {
  const r = await deps.send({ to, subject, text });
  log(run, { at: deps.now(), type: 'email', kind, to, guest_id, subject, ok: r.ok, dryRun: r.dryRun || false, error: r.error, body: text });
  // Remember the Message-ID so a reply can be matched by thread even if it comes from a different address.
  const g = guest_id && run.guests.find((x) => x.guest_id === guest_id);
  if (g && r.messageId && to === g.email) g.msgIds = [...(g.msgIds || []), normId(r.messageId)].slice(-12);
  return r;
}

async function mapLimit(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; await fn(items[idx], idx); }
  });
  await Promise.all(workers);
}

// ---------- validation failure ----------
export async function reportInvalidFile(parsed, deps = defaultDeps) {
  if (!parsed.hostEmailForErrors) return { emailed: false };
  const subject = tpl.subject(parsed.eventIdForErrors || 'INVALID', 'Guest list upload failed');
  const r = await deps.send({ to: parsed.hostEmailForErrors, subject, text: tpl.invalidFileBody(parsed.errors) });
  return { emailed: r.ok, to: parsed.hostEmailForErrors, subject };
}

// ---------- start ----------
export async function createRun(parsed, deps = defaultDeps) {
  const now = deps.now();
  const ev = parsed.event;
  const run = {
    id: `${ev.event_id}-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`.replace(/[^A-Za-z0-9_-]/g, '_'),
    event: ev,
    createdAt: now,
    closeAt: now + ev.rsvp_window_minutes * 60000,
    status: 'open',
    warnings: parsed.warnings || [],
    guests: parsed.guests.map((g) => ({
      ...g,
      response: 'none', // none | attending | declined | unclear | unclear_final
      plusOnes: 0,
      dietary: [],
      optedOut: false,
      clarifySent: false,
      remindersSent: 0,
      invitedAt: now,
      attendingAt: null,
      attendingSeq: null,
      invited: false,
      inviteAttempts: 0,
      replies: [],
    })),
    inviting: true,
    seq: 0,
    log: [],
    report: null,
  };
  log(run, { at: now, type: 'info', message: `Roster accepted: ${run.guests.length} guests, capacity ${ev.venue_capacity}. Window closes in ${ev.rsvp_window_minutes} min.` });
  await store.addRun(run); // saved first, so a slow or interrupted send never loses the run
  await sendInvites(run, deps);
  run.inviting = false;
  await store.saveRun(run);
  return run;
}

// Sends the invite to every guest who has not received one yet (also used to retry failures).
async function sendInvites(run, deps) {
  const ev = run.event;
  const todo = run.guests.filter((g) => !g.invited && (g.inviteAttempts || 0) < 3);
  await mapLimit(todo, 8, async (g) => {
    g.inviteAttempts = (g.inviteAttempts || 0) + 1;
    const r = await mail(run, deps, { to: g.email, subject: tpl.subject(ev.event_id, `You're invited: ${ev.event_name} - please RSVP`), text: tpl.inviteBody(ev, g), kind: 'invite', guest_id: g.guest_id });
    if (r.ok) g.invited = true;
  });
}

// ---------- replies ----------
export async function handleReply(run, guest, text, at, deps = defaultDeps) {
  if (run.status !== 'open') {
    log(run, { at, type: 'info', message: `Reply from ${guest.guest_id} after the window closed was ignored.` });
    return null;
  }
  const parsed = await deps.parse(text);
  guest.replies.push({ at, text: String(text).slice(0, 1000), parsed });
  log(run, { at, type: 'reply', guest_id: guest.guest_id, text: String(text).slice(0, 300), parsed });
  if (parsed.opt_out) guest.optedOut = true;

  if (parsed.intent === 'attending') {
    if (guest.response !== 'attending') { guest.attendingAt = at; run.seq = (run.seq || 0) + 1; guest.attendingSeq = run.seq; }
    guest.response = 'attending';
    guest.plusOnes = parsed.plus_ones;
    guest.dietary = parsed.dietary;
  } else if (parsed.intent === 'declined') {
    guest.response = 'declined';
    guest.plusOnes = 0;
    guest.dietary = [];
  } else {
    // unclear
    if (guest.response === 'attending' || guest.response === 'declined') {
      // an unclear follow-up does not override a clear earlier answer
      log(run, { at, type: 'info', message: `Unclear follow-up from ${guest.guest_id}; keeping earlier answer (${guest.response}).` });
    } else if (!guest.clarifySent && !guest.optedOut) {
      guest.response = 'unclear';
      guest.clarifySent = true;
      await mail(run, deps, { to: guest.email, subject: tpl.subject(run.event.event_id, `Quick check: are you attending ${run.event.event_name}?`), text: tpl.clarifyBody(run.event, guest), kind: 'clarify', guest_id: guest.guest_id });
    } else {
      guest.response = 'unclear_final';
    }
  }
  return parsed;
}

// Find the open run + guest a reply belongs to (prefer the event ID in the subject, then the newest run).
export function matchReply(runs, from, subject, refs = []) {
  const candidates = [];
  const ids = (Array.isArray(refs) ? refs : [refs]).map(normId).filter(Boolean);
  for (const run of runs) {
    if (run.status !== 'open') continue;
    const g = run.guests.find((x) => x.email === from);
    if (g) candidates.push({ run, guest: g, subjectMatch: String(subject).includes(`[${run.event.event_id}]`), byThread: false });
  }
  candidates.sort((a, b) => (b.subjectMatch - a.subjectMatch) || (b.run.createdAt - a.run.createdAt));
  if (candidates[0]) return candidates[0];
  // Sender not in any roster (e.g. an automated responder): match by the email thread instead.
  if (ids.length) {
    const hits = [];
    for (const run of runs) {
      if (run.status !== 'open') continue;
      const g = run.guests.find((x) => (x.msgIds || []).some((m) => ids.includes(m)));
      if (g) hits.push({ run, guest: g, subjectMatch: true, byThread: true });
    }
    hits.sort((a, b) => b.run.createdAt - a.run.createdAt);
    if (hits[0]) return hits[0];
  }
  return null;
}

// ---------- timers ----------
export async function tickRun(run, deps = defaultDeps) {
  if (run.status !== 'open') return run;
  const now = deps.now();
  const ev = run.event;
  if (now < run.closeAt) {
    if (run.guests.some((g) => g.invited === false && (g.inviteAttempts || 0) < 3)) await sendInvites(run, deps);
    const due = run.guests.filter((g) => g.invited !== false && g.response === 'none' && !g.optedOut && g.remindersSent < 2 && now >= g.invitedAt + ev.reminder_gap_minutes * 60000 * (g.remindersSent + 1));
    await mapLimit(due, 5, async (g) => {
      g.remindersSent += 1;
      await mail(run, deps, { to: g.email, subject: tpl.subject(ev.event_id, `Reminder ${g.remindersSent} of 2: please RSVP for ${ev.event_name}`), text: tpl.reminderBody(ev, g), kind: 'reminder', guest_id: g.guest_id });
    });
    return run;
  }
  return finalize(run, deps);
}

// ---------- close ----------
export function allocate(run) {
  const cap = run.event.venue_capacity;
  const attending = run.guests.filter((g) => g.response === 'attending');
  attending.sort((a, b) => (b.vip - a.vip) || (a.attendingAt - b.attendingAt) || ((a.attendingSeq || 0) - (b.attendingSeq || 0)));
  let used = 0;
  const seated = new Set();
  for (const g of attending) {
    const need = 1 + g.plusOnes;
    if (used + need <= cap) { used += need; seated.add(g.guest_id); }
  }
  const lines = run.guests.map((g) => {
    let status, count = 0;
    if (g.response === 'attending') {
      if (seated.has(g.guest_id)) { status = 'ATTENDING'; count = 1 + g.plusOnes; } else status = 'WAITLISTED';
    } else if (g.response === 'declined') status = 'DECLINED';
    else if (g.response === 'unclear' || g.response === 'unclear_final') status = UNCLEAR_FINAL_STATUS;
    else status = 'NO_REPLY';
    return { guest_id: g.guest_id, status, count };
  });
  const dietary = {};
  for (const g of run.guests) {
    if (!seated.has(g.guest_id)) continue;
    for (const d of g.dietary || []) dietary[d.label] = (dietary[d.label] || 0) + d.count;
  }
  return { lines, total: used, dietary };
}

export async function finalize(run, deps = defaultDeps) {
  if (run.status !== 'open') return run;
  run.status = 'closing';
  const ev = run.event;
  const now = deps.now();
  log(run, { at: now, type: 'info', message: 'RSVP window closed.' });

  // 1. VIPs with no reply -> escalate straight away
  for (const g of run.guests.filter((x) => x.vip && x.response === 'none')) {
    await mail(run, deps, { to: ev.host_email, subject: tpl.subject(ev.event_id, `ESCALATION [${g.guest_id}]`), text: tpl.escalationBody(ev, g), kind: 'escalation', guest_id: g.guest_id });
  }

  // 2. Seat allocation
  const report = allocate(run);
  run.report = report;

  // 3. Tell waitlisted guests (unless they opted out)
  for (const line of report.lines.filter((l) => l.status === 'WAITLISTED')) {
    const g = run.guests.find((x) => x.guest_id === line.guest_id);
    if (g.optedOut) continue;
    await mail(run, deps, { to: g.email, subject: tpl.subject(ev.event_id, `You're on the waitlist for ${ev.event_name}`), text: tpl.waitlistBody(ev, g), kind: 'waitlist', guest_id: g.guest_id });
  }

  // 4. Final headcount to host
  await mail(run, deps, { to: ev.host_email, subject: tpl.subject(ev.event_id, 'Final headcount'), text: tpl.finalBody(ev, report), kind: 'final' });

  run.status = 'closed';
  run.closedAt = deps.now();
  return run;
}

// ---------- the scheduler entry point ----------
export async function tickAll({ processInbox } = {}, deps = defaultDeps) {
  const ids = await store.activeRunIds();
  const runs = (await Promise.all(ids.map((id) => store.getRun(id)))).filter(Boolean);
  const summary = { activeRuns: runs.length, repliesProcessed: 0, closed: [] };

  if (processInbox && runs.length) {
    const inbox = await processInbox(async ({ from, subject, text, date, refs }) => {
      const m = matchReply(runs, from, subject, refs);
      if (!m) return;
      await handleReply(m.run, m.guest, text, Math.min(date || deps.now(), deps.now()), deps);
      summary.repliesProcessed++;
    });
    summary.inbox = inbox;
  }

  for (const run of runs) {
    if (run.inviting && deps.now() - run.createdAt < 90000) continue; // upload is still sending the first invites
    run.inviting = false;
    try {
      await tickRun(run, deps);
    } catch (e) {
      log(run, { at: deps.now(), type: 'error', message: `Tick error: ${e?.message || e}` });
      if (run.status === 'closing') run.status = 'open';
    }
    await store.saveRun(run);
    if (run.status === 'closed') { await store.markInactive(run.id); summary.closed.push(run.id); }
  }
  return summary;
}

// ---------- host actions after close (manual, never automatic) ----------
function dietaryFromReport(run) {
  const seated = new Set(run.report.lines.filter((l) => l.status === 'ATTENDING').map((l) => l.guest_id));
  const d = {};
  for (const g of run.guests) {
    if (!seated.has(g.guest_id)) continue;
    for (const x of g.dietary || []) d[x.label] = (d[x.label] || 0) + x.count;
  }
  return d;
}

// action: 'cancel' (free a seated guest's seats) or 'promote' (seat a waitlisted guest if they fit).
export async function adjustSeat(run, guest_id, action, deps = defaultDeps) {
  if (run.status !== 'closed' || !run.report) return { ok: false, error: 'The RSVP window must be closed first.' };
  const line = run.report.lines.find((l) => l.guest_id === guest_id);
  const g = run.guests.find((x) => x.guest_id === guest_id);
  if (!line || !g) return { ok: false, error: 'Unknown guest.' };
  const ev = run.event;
  const now = deps.now();
  let notified = false;
  if (action === 'cancel') {
    if (line.status !== 'ATTENDING') return { ok: false, error: `${guest_id} is not seated.` };
    run.report.total -= line.count;
    line.status = 'DECLINED'; line.count = 0;
    g.response = 'declined'; g.plusOnes = 0; g.dietary = [];
    log(run, { at: now, type: 'info', message: `Host cancelled the seats for ${guest_id}.` });
  } else if (action === 'promote') {
    if (line.status !== 'WAITLISTED') return { ok: false, error: `${guest_id} is not on the waitlist.` };
    const need = 1 + g.plusOnes;
    const free = ev.venue_capacity - run.report.total;
    if (need > free) return { ok: false, error: `Not enough room: ${guest_id} needs ${need} seat(s) but only ${free} are free.` };
    line.status = 'ATTENDING'; line.count = need;
    run.report.total += need;
    log(run, { at: now, type: 'info', message: `Host promoted ${guest_id} from the waitlist.` });
    if (!g.optedOut) {
      await mail(run, deps, { to: g.email, subject: tpl.subject(ev.event_id, `A seat opened up for you at ${ev.event_name}`), text: tpl.promotedBody(ev, g), kind: 'promoted', guest_id });
      notified = true;
    }
  } else return { ok: false, error: 'Unknown action.' };
  run.report.dietary = dietaryFromReport(run);
  await mail(run, deps, { to: ev.host_email, subject: tpl.subject(ev.event_id, 'Final headcount (updated)'), text: tpl.finalBody(ev, run.report), kind: 'final_update' });
  return { ok: true, report: run.report, notified, optedOutNote: action === 'promote' && g.optedOut ? 'Guest opted out of emails, so they were not notified. Contact them personally.' : undefined };
}
