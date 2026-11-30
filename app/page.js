'use client';
import { useEffect, useState, useCallback } from 'react';

const card = { background: '#fff', border: '1px solid #e3dccb', borderRadius: 8, padding: 16, marginBottom: 16 };
const btn = { padding: '8px 14px', border: 0, borderRadius: 6, background: '#2f5d3a', color: '#fff', cursor: 'pointer', marginRight: 8 };
const th = { textAlign: 'left', borderBottom: '1px solid #ddd', padding: 4 };

export default function Home() {
  const [runs, setRuns] = useState([]);
  const [sel, setSel] = useState(null);
  const [run, setRun] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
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
      const r = await fetch('/api/upload', { method: 'POST', body: fd });
      const j = await r.json();
      setResult(j);
      if (j.ok) { setSel(j.run_id); await load(j.run_id); }
    } catch (err) { setResult({ ok: false, errors: [String(err)] }); }
    setBusy(false);
  }

  async function simulate() {
    if (!run || !gid) return;
    const r = await fetch(`/api/runs/${run.id}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guest_id: gid, text }) });
    setLast(await r.json()); setText(''); load(run.id);
  }
  async function closeNow() {
    if (!run) return;
    await fetch(`/api/runs/${run.id}/close`, { method: 'POST' }); load(run.id);
  }

  const left = run ? Math.max(0, Math.round((run.closeAt - now) / 1000)) : 0;

  return (
    <main style={{ maxWidth: 1000, margin: '0 auto', padding: 20 }}>
      <h1>Basil &amp; Brass RSVP Agent</h1>
      <p>Upload a guest list. The agent emails guests, reads replies with AI, follows up, seats people by rules, and emails the host a final headcount.</p>

      <section style={card}>
        <h2>Upload guest list</h2>
        <form onSubmit={upload}>
          <input type="file" name="file" accept=".xlsx" /> <button style={btn} disabled={busy}>{busy ? 'Working...' : 'Upload'}</button>
          <a href="/BasilBrass_Input_Template.xlsx">Download sample template</a>
        </form>
        {result && !result.ok && (
          <div style={{ color: '#a00', marginTop: 12 }}>
            <b>Upload rejected. No guest emails were sent{result.host_notified ? ' (host was notified by email)' : ''}.</b>
            <ul>{(result.errors || []).map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        )}
        {result && result.ok && (
          <div style={{ color: '#2f5d3a', marginTop: 12 }}>
            <b>Run started:</b> {result.run_id}. {result.guests} guests, {result.invites_sent} invites sent, {result.invites_failed} failed. Closes {new Date(result.close_at).toLocaleTimeString()}.
            {result.warnings?.length > 0 && <ul style={{ color: '#a60' }}>{result.warnings.map((x, i) => <li key={i}>{x}</li>)}</ul>}
          </div>
        )}
      </section>

      <section style={card}>
        <h2>Runs</h2>
        {runs.length === 0 && <p>No runs yet.</p>}
        {runs.map((r) => (
          <div key={r.id}><a href="#" onClick={(e) => { e.preventDefault(); setSel(r.id); load(r.id); }} style={{ fontWeight: r.id === sel ? 700 : 400 }}>{r.id}</a> · {r.event_name} · {r.status} · {r.replied}/{r.guests} replied</div>
        ))}
      </section>

      {run && (
        <>
          <section style={card}>
            <h2>{run.event.event_id}: {run.event.event_name}</h2>
            <p>Capacity {run.event.venue_capacity} · host {run.event.host_email} · reminders every {run.event.reminder_gap_minutes} min · status <b>{run.status}</b>
              {run.status === 'open' && <> · closes in {Math.floor(left / 60)}m {left % 60}s</>}</p>
            <button style={btn} onClick={tick}>Check inbox / run timers now</button>
            <button style={{ ...btn, background: '#8a3b12' }} onClick={closeNow} disabled={run.status !== 'open'}>Close window now</button>
          </section>

          <section style={card}>
            <h3>Guests</h3>
            <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse' }}>
              <thead><tr>{['ID', 'Name', 'VIP', 'State', '+1', 'Dietary', 'Reminders', 'Opted out'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{run.guests.map((g) => (
                <tr key={g.guest_id}><td>{g.guest_id}</td><td>{g.name}</td><td>{g.vip ? 'Yes' : ''}</td><td>{g.response}</td><td>{g.plusOnes}</td><td>{g.dietary.map((d) => `${d.label}:${d.count}`).join(', ')}</td><td>{g.remindersSent}</td><td>{g.optedOut ? 'Yes' : ''}</td></tr>
              ))}</tbody>
            </table>
          </section>

          <section style={card}>
            <h3>Simulate a guest reply</h3>
            <select value={gid} onChange={(e) => setGid(e.target.value)}>
              <option value="">Pick guest</option>
              {run.guests.map((g) => <option key={g.guest_id} value={g.guest_id}>{g.guest_id} {g.name}</option>)}
            </select>{' '}
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Yes, bringing my wife, she's vegetarian" style={{ width: 360 }} />{' '}
            <button style={btn} onClick={simulate}>Send reply</button>
            {last && <pre style={{ background: '#f3f0e6', padding: 8, overflow: 'auto' }}>{JSON.stringify(last, null, 2)}</pre>}
          </section>

          {run.report && (
            <section style={card}>
              <h3>Final report</h3>
              <pre style={{ background: '#f3f0e6', padding: 8 }}>{run.report.lines.map((l) => `${l.guest_id} | ${l.status} | ${l.count}`).join('\n')}{`\n\nTotal headcount: ${run.report.total}\n\nDietary requirements:\n`}{Object.entries(run.report.dietary).map(([k, v]) => `${k}: ${v}`).join('\n') || 'None'}</pre>
            </section>
          )}

          <section style={card}>
            <h3>Email / reply log</h3>
            <div style={{ maxHeight: 420, overflow: 'auto', fontSize: 13 }}>
              {[...run.log].reverse().map((l, i) => (
                <div key={i} style={{ borderBottom: '1px solid #eee', padding: '4px 0' }}>
                  <small>{new Date(l.at).toLocaleTimeString()}</small>{' '}
                  {l.type === 'email' && <span><b>EMAIL {l.kind}</b> to {l.to} {l.ok ? '' : '(FAILED)'}{l.dryRun ? ' (dry run)' : ''}: {l.subject}</span>}
                  {l.type === 'reply' && <span><b>REPLY {l.guest_id}</b>: &ldquo;{l.text}&rdquo; <code>{JSON.stringify(l.parsed)}</code></span>}
                  {(l.type === 'info' || l.type === 'error') && <span>{l.message}</span>}
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
