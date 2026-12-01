'use client';
import { useEffect, useState, useCallback } from 'react';

const STATE_LABEL = { none: 'No reply', attending: 'Attending', declined: 'Declined', unclear: 'Unclear', unclear_final: 'Unclear' };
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
    if (!run || !confirm('Close the RSVP window now? Final emails will be sent.')) return;
    await fetch(`/api/runs/${run.id}/close`, { method: 'POST' }); load(run.id);
  }
  function pick(id) { setSel(id); setLast(null); load(id); }

  const left = run ? Math.max(0, Math.round((run.closeAt - now) / 1000)) : 0;
  const open = run?.status === 'open';
  const seats = run ? run.guests.filter((g) => g.response === 'attending').reduce((n, g) => n + 1 + g.plusOnes, 0) : 0;
  const cap = run?.event.venue_capacity || 0;
  const replied = run ? run.guests.filter((g) => g.response !== 'none').length : 0;
  const reminders = run ? run.guests.reduce((n, g) => n + g.remindersSent, 0) : 0;
  const reportText = run?.report
    ? `${run.report.lines.map((l) => `${l.guest_id} | ${l.status} | ${l.count}`).join('\n')}\n\nTotal headcount: ${run.report.total}\n\nDietary requirements:\n${Object.entries(run.report.dietary).map(([k, v]) => `${k}: ${v}`).join('\n') || 'None'}`
    : '';

  return (
    <>
      <header className="hero">
        <div className="wrap">
          <div className="brand"><div className="mark">B</div><b>Basil &amp; Brass Events</b></div>
          <h1>RSVPs that run themselves</h1>
          <p>Upload your guest list. The agent emails every guest, reads their replies, follows up, seats people by the rules, and sends you a clean final headcount.</p>
          <div className="steps"><span><i>1</i>Upload list</span><span><i>2</i>Guests reply by email</span><span><i>3</i>AI reads, code decides</span><span><i>4</i>Final headcount to host</span></div>
        </div>
      </header>

      <main className="wrap">
        <section className="card">
          <h2>Upload guest list</h2>
          <p className="sub">An .xlsx with a <b>Guests</b> sheet and an <b>Event</b> sheet. Problems are reported here and emailed to the host; no guest is contacted until the file is valid.</p>
          <form onSubmit={upload} className="drop">
            <input type="file" name="file" accept=".xlsx" onChange={(e) => setFileName(e.target.files[0]?.name || '')} />
            <button className="btn" disabled={busy}>{busy ? 'Sending invites…' : 'Upload & start'}</button>
            <a className="link" href="/BasilBrass_Input_Template.xlsx">Download sample template</a>
          </form>
          {result && !result.ok && (
            <div className="alert err">
              <b>Upload rejected. No guest emails were sent{result.host_notified ? ' (the host was notified by email)' : ''}.</b>
              <ul>{(result.errors || []).map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          )}
          {result && result.ok && (
            <div className="alert okk">
              <b>Run started: {result.run_id}</b><br />
              {result.guests} guests · {result.invites_sent} invites sent · {result.invites_failed} failed · closes {new Date(result.close_at).toLocaleTimeString()}
              {result.warnings?.length > 0 && <div className="alert warn"><ul>{result.warnings.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
            </div>
          )}
        </section>

        <section className="card">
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
                  <h2>{run.event.event_name}</h2>
                  <p className="sub" style={{ margin: '4px 0 0' }}>{run.event.event_id} · host {run.event.host_email} · reminders every {run.event.reminder_gap_minutes} min · {run.id}</p>
                  <span className={`pill ${open ? 'open' : 'closed'}`} style={{ marginTop: 10 }}>{open ? 'Open for RSVPs' : 'Closed'}</span>
                </div>
                {open && <div className="timer"><small>Closes in</small>{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</div>}
              </div>
              <div className="stats">
                <div className="stat"><b>{run.guests.length}</b><span>Guests invited</span></div>
                <div className="stat"><b>{replied}</b><span>Replied</span></div>
                <div className="stat"><b>{seats} / {cap}</b><span>Seats claimed</span><div className="bar"><div style={{ width: `${Math.min(100, cap ? (seats / cap) * 100 : 0)}%` }} /></div></div>
                <div className="stat"><b>{reminders}</b><span>Reminders sent</span></div>
              </div>
              <div className="actions">
                <button className="btn ghost" onClick={tick}>Check inbox &amp; run timers now</button>
                <button className="btn danger" onClick={closeNow} disabled={!open}>Close window now (demo)</button>
              </div>
            </section>

            <section className="card">
              <h2>Guests</h2>
              <div className="tablewrap">
                <table>
                  <thead><tr><th>ID</th><th>Name</th><th>Status</th><th>Plus-ones</th><th>Dietary</th><th>Reminders</th><th>Opted out</th></tr></thead>
                  <tbody>{run.guests.map((g) => (
                    <tr key={g.guest_id}>
                      <td><b>{g.guest_id}</b></td>
                      <td>{g.name}{g.vip && <span className="vip">VIP</span>}</td>
                      <td><span className={`badge ${g.response}`}>{STATE_LABEL[g.response] || g.response}</span></td>
                      <td>{g.plusOnes}</td>
                      <td>{g.dietary.map((d) => `${d.label} ×${d.count}`).join(', ') || '—'}</td>
                      <td>{g.remindersSent} / 2</td>
                      <td>{g.optedOut ? 'Yes' : '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </section>

            {run.report && (
              <section className="card">
                <h2>Final report</h2>
                <p className="sub">Exactly what the host receives, with subject <b>[{run.event.event_id}] Final headcount</b>.</p>
                <pre>{reportText}</pre>
              </section>
            )}

            <section className="card">
              <h2>Simulate a guest reply</h2>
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
              <h2>Activity</h2>
              <p className="sub">Every email sent and every reply received, newest first.</p>
              <div className="timeline">
                {[...run.log].reverse().map((l, i) => (
                  <div className="ev" key={i}>
                    <time>{fmt(l.at)}</time>
                    <div>
                      {l.type === 'email' && <><span className={`tag ${l.kind}`}>{l.kind}</span>to {l.to}{!l.ok && <b style={{ color: '#b42318' }}> · FAILED</b>}{l.dryRun && ' · dry run'}<code>{l.subject}</code></>}
                      {l.type === 'reply' && <><span className="tag reply">Reply {l.guest_id}</span>“{l.text}”<code>{JSON.stringify(l.parsed)}</code></>}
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
