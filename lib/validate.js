// Parses and validates the uploaded Excel roster.
// Returns { ok, errors[], warnings[], event, guests, hostEmailForErrors, eventIdForErrors }
import * as XLSX from 'xlsx';

export const MAX_GUESTS = 300;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[\s\-]+/g, '_');
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());

export function isEmail(v) {
  return EMAIL_RE.test(str(v));
}

function findSheet(wb, name) {
  const key = wb.SheetNames.find((n) => norm(n) === norm(name));
  return key ? wb.Sheets[key] : null;
}

function rowsAsObjects(sheet) {
  // header row -> normalized keys; skip fully empty rows
  const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: false, raw: true });
  if (!raw.length) return { headers: [], rows: [] };
  const headers = raw[0].map(norm);
  const rows = raw
    .slice(1)
    .map((r, i) => {
      const o = { __row: i + 2 };
      headers.forEach((h, j) => { if (h) o[h] = r[j]; });
      return o;
    })
    .filter((o) => headers.some((h) => h && str(o[h]) !== ''));
  return { headers, rows };
}

function parseVip(v) {
  const s = str(v).toLowerCase();
  if (s === '' ) return { ok: true, value: false };
  if (['yes', 'y', 'true', '1', 'vip'].includes(s)) return { ok: true, value: true };
  if (['no', 'n', 'false', '0'].includes(s)) return { ok: true, value: false };
  return { ok: false };
}

function posNumber(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseRoster(buffer) {
  const errors = [];
  const warnings = [];
  let wb;
  // .xlsx is a zip ("PK"), legacy .xls is an OLE file (D0 CF). Anything else (pdf, txt, csv...) is not Excel.
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const isZip = b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;
  const isOle = b.length > 4 && b[0] === 0xd0 && b[1] === 0xcf;
  if (!isZip && !isOle) {
    return { ok: false, errors: ['The file could not be read as an Excel workbook (.xlsx). Please upload a valid .xlsx file.'], warnings };
  }
  try {
    wb = XLSX.read(buffer, { type: 'buffer' });
  } catch (e) {
    return { ok: false, errors: ['The file could not be read as an Excel workbook (.xlsx).'], warnings };
  }
  if (!wb || !wb.SheetNames || wb.SheetNames.length === 0) {
    return { ok: false, errors: ['The workbook has no sheets.'], warnings };
  }

  const guestSheet = findSheet(wb, 'Guests');
  const eventSheet = findSheet(wb, 'Event');
  if (!guestSheet) errors.push('Missing sheet "Guests".');
  if (!eventSheet) errors.push('Missing sheet "Event".');

  // ---------- Event ----------
  let event = null;
  let hostEmailForErrors = null;
  let eventIdForErrors = null;
  if (eventSheet) {
    const { headers, rows } = rowsAsObjects(eventSheet);
    const required = ['event_id', 'event_name', 'venue_capacity', 'host_email', 'reminder_gap_minutes', 'rsvp_window_minutes'];
    const missingCols = required.filter((c) => !headers.includes(c));
    if (missingCols.length) errors.push(`Event sheet is missing column(s): ${missingCols.join(', ')}.`);
    if (rows.length === 0) {
      errors.push('Event sheet has no event row.');
    } else {
      if (rows.length > 1) warnings.push('Event sheet has more than one row; only the first row was used.');
      const r = rows[0];
      const has = (c) => headers.includes(c);
      const event_id = str(r.event_id);
      const host_email = str(r.host_email);
      eventIdForErrors = event_id || null;
      if (has('event_id') && !event_id) errors.push('Event is missing event_id.');
      if (!has('host_email')) { /* reported as a missing column above */ }
      else if (!host_email) errors.push('Event has no host email (host_email is empty).');
      else if (!isEmail(host_email)) errors.push(`Host email "${host_email}" is not a valid email address.`);
      else hostEmailForErrors = host_email;

      const cap = posNumber(r.venue_capacity);
      if (has('venue_capacity') && (cap === null || !Number.isInteger(cap))) errors.push(`venue_capacity must be a whole number greater than 0 (got "${str(r.venue_capacity)}").`);
      const gap = posNumber(r.reminder_gap_minutes);
      if (has('reminder_gap_minutes') && gap === null) errors.push(`reminder_gap_minutes must be a number greater than 0 (got "${str(r.reminder_gap_minutes)}").`);
      const win = posNumber(r.rsvp_window_minutes);
      if (has('rsvp_window_minutes') && win === null) errors.push(`rsvp_window_minutes must be a number greater than 0 (got "${str(r.rsvp_window_minutes)}").`);
      if (gap !== null && win !== null && gap >= win) warnings.push('reminder_gap_minutes is not shorter than rsvp_window_minutes, so no reminders will be sent before the window closes.');
      if (win !== null && win > 120) warnings.push('rsvp_window_minutes is longer than 2 hours.');

      event = {
        event_id,
        event_name: str(r.event_name) || event_id,
        venue_capacity: cap,
        host_email,
        reminder_gap_minutes: gap,
        rsvp_window_minutes: win,
      };
    }
  }

  // ---------- Guests ----------
  const guests = [];
  if (guestSheet) {
    const { headers, rows } = rowsAsObjects(guestSheet);
    const required = ['guest_id', 'name', 'email', 'vip'];
    const missingCols = required.filter((c) => !headers.includes(c));
    if (missingCols.length) errors.push(`Guests sheet is missing column(s): ${missingCols.join(', ')}.`);
    if (rows.length === 0) errors.push('Guest list is empty.');
    if (rows.length > MAX_GUESTS) errors.push(`Guest list has ${rows.length} guests; the maximum per upload is ${MAX_GUESTS}.`);
    const seenIds = new Set();
    const seenEmails = new Map();
    for (const r of rows) {
      const id = str(r.guest_id);
      const email = str(r.email);
      const label = id || `row ${r.__row}`;
      if (!id) errors.push(`Guests row ${r.__row}: missing guest_id.`);
      else if (seenIds.has(id.toLowerCase())) errors.push(`Duplicate guest_id "${id}".`);
      if (id) seenIds.add(id.toLowerCase());
      if (!email) errors.push(`Guest ${label} has no email.`);
      else if (!isEmail(email)) errors.push(`Guest ${label} has an invalid email "${email}".`);
      else if (seenEmails.has(email.toLowerCase())) errors.push(`Guest ${label} has the same email as ${seenEmails.get(email.toLowerCase())} (${email}).`);
      else seenEmails.set(email.toLowerCase(), label);
      const vip = parseVip(r.vip);
      if (!vip.ok) errors.push(`Guest ${label} has an unrecognised vip value "${str(r.vip)}" (use Yes or No).`);
      guests.push({ guest_id: id, name: str(r.name) || id, email: email.toLowerCase(), vip: vip.ok ? vip.value : false });
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    event,
    guests,
    hostEmailForErrors,
    eventIdForErrors,
  };
}
