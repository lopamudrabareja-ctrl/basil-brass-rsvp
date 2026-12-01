'use client';
import { useEffect, useState, useCallback } from 'react';

const STATE_LABEL = { none: 'No reply', attending: 'Attending', declined: 'Declined', unclear: 'Unclear', unclear_final: 'Unclear' };
const ALLERGY = /allerg|nut|gluten|celiac|coeliac|shellfish|lactose|dairy|egg|soy|sesame/i;
const REPORT_LABEL = { ATTENDING: 'Attending', DECLINED: 'Declined', WAITLISTED: 'Waitlisted', NO_REPLY: 'No reply' };
const fmt = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function Home() {
  const [runs, setRuns] = useState([]);
  const [sel, setSel] = useState(null);
  const [run, setRun] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const [gid, setGid] = useState('');
  const [text, setText] = useState('');
  const [last, setLast] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [showRate, setShowRate] = useState(70);
  const [seatMsg, setSeatMsg] = useState(null);
  const [armed, setArmed] = useState('');
  const arm = (key, fn) => { if (armed === key) { setArmed(''); fn(); } else { setArmed(key); setTimeout(() => setArmed((a) => (a === key ? '' : a)), 5000); } };

  const load = useCallback(async (id) => {
    try {
      const r = await (await fetch('/api/runs')).json();
      setRuns(r.runs || []);
      const use = id || sel || r.runs?.[0]?.id;
      if (use) {
        if (!sel) setSel(use);
        const d = await (await fetch(`/api/runs/${use}`)).json();
        if (d.ok) setRun(d.run);
      }
    } catch {}
  }, [sel]);

  const tick = useCallback(async () => {
    try { await fetch('/api/tick'); } catch {}
    await load();
  }, [load]);

  useEffect(() => { tick(); const i = setInterval(tick, 30000); return () => clearInterval(i); }, [tick]);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);

  async function upload(e) {
    e.preventDefault();
    const f = e.target.file.files[0];
    if (!f) { setResult({ ok: false, errors: ['Choose an .xlsx file first.'] }); return; }
    setBusy(true); setResult(null);
    const fd = new FormData(); fd.append('file', f);
    try {
      const j = await (await fetch('/api/upload', { method: 'POST', body: fd })).json();
      setResult(j);
      if (j.ok) { setSel(j.run_id); await load(j.run_id); }
    } catch (err) { setResult({ ok: false, errors: [String(err)] }); }
    setBusy(false);
  }

  async function simulate() {
    if (!run || !gid || !text.trim()) return;
    const r = await fetch(`/api/runs/${run.id}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guest_id: gid, text }) });
    setLast(await r.json()); setText(''); load(run.id);
  }
  async function closeNow() {
    if (!run) return;
    await fetch(`/api/runs/${run.id}/close`, { method: 'POST' }); load(run.id);
  }
  async function seatAction(guest_id, action) {
    const r = await fetch(`/api/runs/${run.id}/seat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guest_id, action }) });
    const j = await r.json();
    setSeatMsg(j.ok ? { ok: true, text: j.optedOutNote || 'Done. Updated headcount sent to the host.' } : { ok: false, text: (j.errors || ['Failed']).join(' ') });
    load(run.id);
  }
  function pick(id) { setSel(id); setLast(null); load(id); }

  const left = run ? Math.max(0, Math.round((run.closeAt - now) / 1000)) : 0;
  const open = run?.status === 'open';
  const seats = run ? run.guests.filter((g) => g.response === 'attending').reduce((n, g) => n + 1 + g.plusOnes, 0) : 0;
  const cap = run?.event.venue_capacity || 0;
  const replied = run ? run.guests.filter((g) => g.response !== 'none').length : 0;
  const reminders = run ? run.guests.reduce((n, g) => n + g.remindersSent, 0) : 0;
  const lineOf = (id) => run?.report?.lines.find((l) => l.guest_id === id);
  const pending = run ? run.guests.filter((g) => (g.response === 'none' || g.response === 'unclear') && !g.optedOut).length : 0;
  const expectedExtra = Math.round((pending * showRate) / 100);
  const recommended = Math.min(cap, seats + expectedExtra);
  const attention = [];
  if (run) {
    for (const g of run.guests) {
      const diets = g.dietary.map((d) => d.label).filter((l) => ALLERGY.test(l));
      if (open && g.vip && g.response === 'none') attention.push({ tone: 'bad', text: `VIP ${g.name} (${g.guest_id}) has not replied. The host will be escalated at close; consider a personal call now.` });
      if (open && g.response === 'unclear') attention.push({ tone: 'warn', text: `${g.name} (${g.guest_id}) gave an unclear answer. One clarification was sent; unanswered counts as not attending.` });
      if (diets.length && g.response === 'attending') attention.push({ tone: 'bad', text: `${g.name} (${g.guest_id}) has an allergy (${diets.join(', ')}). Tell the caterer; allergies are safety-critical.` });
      const lastRead = g.replies?.length ? g.replies[g.replies.length - 1].parsed : null;
      if (lastRead?.source === 'rules') attention.push({ tone: 'warn', text: `${g.name} (${g.guest_id}): the AI was unavailable, so this reply was read by the simple backup reader. Double-check it.` });
      if (g.optedOut) attention.push({ tone: 'info', text: `${g.name} (${g.guest_id}) asked not to be emailed again. Contact them personally if needed.` });
    }
    const failed = run.log.filter((l) => l.type === 'email' && !l.ok).length;
    if (failed) attention.push({ tone: 'bad', text: `${failed} email(s) failed to send. Check the Activity log for the reason.` });
    const waiting = run.report ? run.report.lines.filter((l) => l.status === 'WAITLISTED').length : 0;
    if (waiting) attention.push({ tone: 'warn', text: `${waiting} guest(s) are waitlisted. If a seat frees up, promote one below.` });
  }
  const reportText = run?.report
    ? `${run.report.lines.map((l) => `${l.guest_id} | ${l.status} | ${l.count}`).join('\n')}\n\nTotal headcount: ${run.report.total}\n\nDietary requirements:\n${Object.entries(run.report.dietary).map(([k, v]) => `${k}: ${v}`).join('\n') || 'None'}`
    : '';

  return (
    <>
      <header className="hero">
        <div className="wrap">
          <div className="brand"><div className="mark">B</div><b>Basil &amp; Brass Events</b></div>
          <div className="eyebrow">The Guest List</div>
          <h1>One headcount <em>everyone</em> agrees on</h1>
          <div className="rule" />
          <p>Caterer, venue and host, all reading the same number. Upload your guest list; the agent invites, follows up, reads every reply and seats people by the rules.</p>
          <div className="steps"><span><i>1</i>Upload list</span><span><i>2</i>Guests reply by email</span><span><i>3</i>AI reads, code decides</span><span><i>4</i>Final headcount to host</span></div>
        </div>
      </header>

      <main className="wrap">
        <section className="card">
          <div className="eyebrow">Step one</div><h2>Upload your guest list</h2>
          <p className="sub">An .xlsx with a <b>Guests</b> sheet and an <b>Event</b> sheet. Problems are reported here and emailed to the host; no guest is contacted until the file is valid.</p>
          <form onSubmit={upload} className="drop">
            <input type="file" name="file" accept=".xlsx" onChange={(e) => setFileName(e.target.files[0]?.name || '')} />
            <button className="btn" disabled={busy}>{busy ? 'Sending invites…' : 'Upload & start'}</button>
            <a className="link" href="/BasilBrass_Input_Template.xlsx">Download sample template</a>
          </form>
          {result && !result.ok && (
            <div className="alert err" role="alert" data-result="rejected">
              <b>Upload rejected. No guest emails were sent{result.host_notified ? ' (the host was notified by email)' : ''}.</b>
              <ul>{(result.errors || []).map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          )}
          {result && result.ok && (
            <div className="alert okk" role="status" data-result="accepted">
              <b>Upload accepted. Run started: {result.run_id}</b><br />
              {result.guests} guests · {result.invites_sent} invites sent · {result.invites_failed} failed · closes {new Date(result.close_at).toLocaleTimeString()}
              {result.warnings?.length > 0 && <div className="alert warn"><ul>{result.warnings.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
            </div>
          )}
        </section>

        <section className="card">
          <div className="eyebrow">Your events</div>
          <h2>Runs</h2>
          <p className="sub">Each upload is its own run. Select one to follow it.</p>
          {runs.length === 0 && <div className="empty">No runs yet. Upload a guest list above.</div>}
          <div className="chips">
            {runs.map((r) => (
              <button key={r.id} className={`chip ${r.id === sel ? 'on' : ''}`} onClick={() => pick(r.id)}>
                <span className={`dot ${r.status === 'open' ? '' : 'closed'}`} />{r.id}<span style={{ color: '#6b7568' }}>· {r.event_name} · {r.replied}/{r.guests} replied</span>
              </button>
            ))}
          </div>
        </section>

        {run && (
          <>
            <section className="card">
              <div className="head">
                <div>
                  <div className="eyebrow">{run.event.event_id}</div><h2>{run.event.event_name}</h2>
                  <p className="sub" style={{ margin: '4px 0 0' }}>{run.event.event_id} · host {run.event.host_email} · reminders every {run.event.reminder_gap_minutes} min · {run.id}</p>
                  <span className={`pill ${open ? 'open' : 'closed'}`} style={{ marginTop: 10 }}>{open ? 'Open for RSVPs' : 'Closed'}</span>
                </div>
                {open && <div className="timer"><small>Closes in</small>{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</div>}
              </div>
              <div className="stats">
                <div className="stat"><b>{run.guests.length}</b><span>Invited</span></div>
                <div className="stat"><b>{replied}</b><span>Replied</span></div>
                <div className="stat"><b>{seats} / {cap}</b><span>Seats claimed</span><div className="bar"><div style={{ width: `${Math.min(100, cap ? (seats / cap) * 100 : 0)}%` }} /></div></div>
                <div className="stat"><b>{reminders}</b><span>Reminders sent</span></div>
              </div>
              <div className="actions">
                <button className="btn ghost" onClick={tick}>Check inbox &amp; run timers now</button>
                <button className="btn danger" onClick={() => arm('close', closeNow)} disabled={!open}>{armed === 'close' ? 'Click again to confirm' : 'Close window now (demo)'}</button>
              </div>
            </section>

            <section className="card">
              <div className="eyebrow">Host desk</div><h2>Needs your attention</h2>
              <p className="sub">Things a host would otherwise have to hunt for.</p>
              {attention.length === 0 && <div className="empty">Nothing needs attention right now.</div>}
              {attention.map((a, i) => <div key={i} className={`note ${a.tone}`}>{a.text}</div>)}
            </section>

            <section className="card">
              <div className="eyebrow">For the caterer</div><h2>Catering planner</h2>
              {open ? (
                <>
                  <p className="sub">What to tell the caterer if you had to decide now. Final numbers come from the report when the window closes.</p>
                  <div className="stats">
                    <div className="stat"><b>{seats}</b><span>Confirmed seats</span></div>
                    <div className="stat"><b>{pending}</b><span>Guests still pending</span></div>
                    <div className="stat"><b>+{expectedExtra}</b><span>Expected from pending</span></div>
                    <div className="stat"><b>{recommended}</b><span>Suggested guarantee (max {cap})</span></div>
                  </div>
                  <label className="slider">Assume <b>{showRate}%</b> of pending guests say yes
                    <input type="range" min="0" max="100" step="5" value={showRate} onChange={(e) => setShowRate(Number(e.target.value))} />
                  </label>
                </>
              ) : (
                <>
                  <p className="sub">Final numbers for the caterer.</p>
                  <div className="stats">
                    <div className="stat"><b>{run.report?.total ?? 0}</b><span>Seated headcount</span></div>
                    <div className="stat"><b>{Math.max(0, cap - (run.report?.total ?? 0))}</b><span>Seats still free</span></div>
                    <div className="stat"><b>{Object.keys(run.report?.dietary || {}).length}</b><span>Dietary types</span></div>
                  </div>
                </>
              )}
              <div className="actions" style={{ marginTop: 12 }}>
                <a className="btn ghost" href={`/api/runs/${run.id}/export`}>Download CSV</a>
              </div>
            </section>

            <section className="card">
              <div className="eyebrow">The roster</div>
              <h2>Guests</h2>
              <div className="tablewrap">
                <table>
                  <thead><tr><th>ID</th><th>Name</th><th>Status</th><th>Plus-ones</th><th>Dietary</th><th>Reminders</th><th>Opted out</th>{run.report && <th>Host action</th>}</tr></thead>
                  <tbody>{run.guests.map((g) => (
                    <tr key={g.guest_id}>
                      <td><b>{g.guest_id}</b></td>
                      <td>{g.name}{g.vip && <span className="vip">VIP</span>}</td>
                      <td>{lineOf(g.guest_id) ? <span className={`badge ${lineOf(g.guest_id).status}`}>{REPORT_LABEL[lineOf(g.guest_id).status]}{lineOf(g.guest_id).count ? ` · ${lineOf(g.guest_id).count} seat(s)` : ''}</span> : <span className={`badge ${g.response}`}>{STATE_LABEL[g.response] || g.response}</span>}</td>
                      <td>{g.plusOnes}</td>
                      <td>{g.dietary.map((d) => `${d.label} ×${d.count}`).join(', ') || '—'}</td>
                      <td>{g.remindersSent} / 2</td>
                      <td>{g.optedOut ? 'Yes' : '—'}</td>
                      {run.report && <td>
                        {lineOf(g.guest_id)?.status === 'ATTENDING' && <button className="btn danger sm" onClick={() => arm('c' + g.guest_id, () => seatAction(g.guest_id, 'cancel'))}>{armed === 'c' + g.guest_id ? 'Confirm?' : 'Cancel seat'}</button>}
                        {lineOf(g.guest_id)?.status === 'WAITLISTED' && <button className="btn sm" onClick={() => arm('p' + g.guest_id, () => seatAction(g.guest_id, 'promote'))}>{armed === 'p' + g.guest_id ? 'Confirm?' : 'Promote'}</button>}
                      </td>}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              {seatMsg && <div className={`alert ${seatMsg.ok ? 'okk' : 'err'}`}>{seatMsg.text}</div>}
            </section>

            {run.report && (
              <section className="card">
                <div className="eyebrow">Sent to the host</div>
                <h2>Final report</h2>
                <p className="sub">Exactly what the host receives, with subject <b>[{run.event.event_id}] Final headcount</b>.</p>
                <pre>{reportText}</pre>
              </section>
            )}

            <section className="card">
              <div className="eyebrow">Demo</div><h2>Simulate a guest reply</h2>
              <p className="sub">For demos: type what a guest would write and see how the AI reads it. Works while the window is open.</p>
              <div className="form">
                <select value={gid} onChange={(e) => setGid(e.target.value)}>
                  <option value="">Choose guest…</option>
                  {run.guests.map((g) => <option key={g.guest_id} value={g.guest_id}>{g.guest_id} · {g.name}</option>)}
                </select>
                <input type="text" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && simulate()} placeholder="Yes, bringing my wife, she's vegetarian" />
                <button className="btn" onClick={simulate} disabled={!open || !gid || !text.trim()}>Send reply</button>
              </div>
              {last && <pre>{last.ignored ? 'Ignored: the RSVP window is closed.' : JSON.stringify(last.parsed ?? last, null, 2)}</pre>}
            </section>

            <section className="card">
              <div className="eyebrow">Every email and reply</div><h2>Activity</h2>
              <p className="sub">Every email sent and every reply received, newest first.</p>
              <div className="timeline">
                {[...run.log].reverse().map((l, i) => (
                  <div className="ev" key={i}>
                    <time>{fmt(l.at)}</time>
                    <div>
                      {l.type === 'email' && <><span className={`tag ${l.kind}`}>{l.kind}</span>to {l.to}{!l.ok && <b style={{ color: '#b42318' }}> · FAILED</b>}{l.dryRun && ' · dry run'}<code>{l.subject}</code></>}
                      {l.type === 'reply' && <><span className="tag reply">Reply {l.guest_id}</span>“{l.text}”{l.parsed?.reason && <em style={{ display: 'block', color: '#7a7766', marginTop: 4 }}>Evidence: “{l.parsed.reason}”</em>}<code>{JSON.stringify(l.parsed)}</code></>}
                      {(l.type === 'info' || l.type === 'error') && <span>{l.message}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </>
  );
}
