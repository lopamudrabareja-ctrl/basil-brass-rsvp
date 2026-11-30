# Basil & Brass RSVP Agent: Build Context (Mesa AI Mid-term)

> Give this file to Claude Code as the project brief. Every design decision below is already made, so don't revisit them unless something breaks.
> **Deadline: TODAY.** Optimise for "works end-to-end on Vercel and passes automated tests", not polish.

---

## 0. What we're building (plain English)

A website that runs RSVPs for an event on its own:
1. The host uploads an Excel guest list.
2. The app checks the file. If it's broken, it tells the host and emails no guests.
3. It emails every guest: coming? bringing anyone? dietary needs?
4. Guests reply in normal language. **Gemini** reads each reply (yes/no/unsure, plus-ones, diet, "stop emailing").
5. It follows up automatically: reminders (max 2), one clarification for "maybe", never emails people who said no or stop.
6. When time is up, **code** (not AI) assigns seats: within capacity, VIPs first, then reply order, the rest waitlisted. A VIP with no reply goes into an ESCALATION email to the host.
7. The host gets one "Final headcount" email.

Excel in → the app emails guests → the AI reads replies → code applies the rules → the host gets a clean headcount.

## How to work (instructions for Claude Code)

- The files in `lib/` are a **starter that has NOT been run yet**. Read them first, fix any bugs, and keep the design.
- Build the TODO items in section 6 (API routes, UI, `scripts/test.mjs`).
- Write `scripts/test.mjs` using fake `send/parse/now` deps covering the cases in section 9, and make them pass. (Note: `lib/` uses extensionless imports, so either add `.js` extensions or run tests in a way that resolves them.)
- Run `npm run build` and fix all errors before saying you're done.
- Then help me: push to a public GitHub repo, deploy on Vercel, add env vars, connect Upstash, set up cron-job.org (section 8).
- Keep it simple; the deadline is today.

---

## 1. The assignment (what's graded)

Build a live web app for **Basil & Brass**, an events agency in Pune. The host uploads one Excel guest list, and the system then runs the whole RSVP process by email with no human chasing guests. When the RSVP window closes, it emails the host a **final headcount + dietary summary**.

Grading (100 marks, automated script + human):

| Item | Marks | What it means for us |
|---|---|---|
| Link opens | 10 | Vercel URL loads, **no login wall** |
| Case tests pass | 20 | Script uploads new .xlsx files → app processes start to finish without breaking |
| Output as expected | 15 | Exact email subjects + exact line format below |
| Exceptions as expected | 15 | Bad/missing input → clear error to host, **no guest emails**, app never crashes |
| Demo video | 20 | Screen recording, own voice, end to end |
| GitHub repo | 10 | **Public**, complete code |
| Vercel deployment | 10 | Live app = same code as repo |

**0 marks for any link that's wrong, private or behind a login.**

---

## 2. Input format (exact)

One `.xlsx`, two sheets:

**Sheet `Guests`** with columns `guest_id | name | email | vip`
```
G001 | Neha Joshi | neha.joshi@example.com | Yes
```

**Sheet `Event`** with one row and columns `event_id | event_name | venue_capacity | host_email | reminder_gap_minutes | rsvp_window_minutes`
```
EV-01 | Annual Client Dinner | 60 | host@example.com | 15 | 45
```

Guests are reachable by **email only**.

---

## 3. Business rules (from the brief, so implement exactly)

1. At start, email **every** guest **once**: are you coming? bringing anyone? dietary needs?
2. Guests who haven't replied get a reminder every `reminder_gap_minutes`, **max 2 reminders** in total, and only before the window closes.
3. A guest who **declined** is never emailed again. Neither is anyone who **asks to be left alone** (opt-out).
4. Replies are free text. A **"maybe" / unclear** reply gets **exactly one** clarifying email. If the guest is still unclear after that (or never answers the clarification), count them as **not attending**.
5. Plus-ones take seats: **guests + plus-ones ≤ venue_capacity**.
6. Over capacity → **VIPs seated first**, then everyone else **in the order they replied**. Whoever doesn't fit is **WAITLISTED** and gets an email saying clearly that they're on the waitlist.
7. A VIP with **no reply** at close → not counted, and the host gets an immediate separate email with subject `[EV-01] ESCALATION [G004]`.
8. The system emails **guests and the host only**. It **never contacts the caterer**.
9. Window closes `rsvp_window_minutes` after the first email (expected within 2 hours of upload).
10. **Every** email subject starts with `[EVENT_ID]`, e.g. `[EV-01] ...`
11. Invalid file → tell the host clearly what's wrong, and **nothing goes out to guests**.

### Final output: one email to the host
Subject: `[EV-01] Final headcount`
```
G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | WAITLISTED | 0
G004 | NO_REPLY | 0

Total headcount: 2

Dietary requirements:
Vegetarian: 2
```
- One line per guest, **in roster order**. Format: `ID | STATUS | seats` (seats = guest + plus-ones; 0 unless ATTENDING).
- Statuses: only `ATTENDING`, `DECLINED`, `WAITLISTED`, `NO_REPLY`.
- Total = sum of seats of ATTENDING guests (includes plus-ones).
- Dietary counts cover **seated (ATTENDING) people only**, and include plus-ones' needs.

---

## 4. Decisions already made

| Topic | Decision |
|---|---|
| Stack | **Next.js 15 (App Router, plain JS)** on **Vercel**, public GitHub repo |
| Email send | **Gmail SMTP** via `nodemailer`, using a dedicated Gmail account + **App Password** (no domain needed) |
| Email receive | **Gmail IMAP** via `imapflow` + `mailparser`. Poll UNSEEN messages on every tick, mark them read after processing |
| AI | **Gemini** (`gemini-2.5-flash`, JSON mode, temperature 0) reads each reply. **Rule-based fallback** if the AI call fails, so the app never crashes |
| Storage | **Upstash Redis** (Vercel → Storage → Upstash, free). Env `KV_REST_API_URL`/`KV_REST_API_TOKEN`. Falls back to in-memory locally |
| Scheduler | `GET /api/tick` does all time-based work. Triggered by **cron-job.org every 1 min** (free; Vercel Hobby cron only runs daily) **plus** the dashboard page polls it every 30 s while open. Redis lock prevents double sends |
| Seat-allocation order | Sort ATTENDING by `vip desc`, then `attendingAt asc` (time of the reply that made them "attending"). Go through in order; if a party fits, seat it, otherwise WAITLIST it and **keep going** (a smaller party later may still fit) |
| Unclear after clarification | Reported as **`DECLINED | 0`** (constant `UNCLEAR_FINAL_STATUS` in `engine.js`, easy to flip to NO_REPLY) |
| Unclear follow-up after a clear answer | Keep the earlier clear answer |
| Changing mind before close | Latest clear answer wins (yes → no or no → yes). Opt-out is permanent |
| Reply after window closed | Ignored and logged |
| Opt-out + attending ("I'll come, stop emailing") | Counted ATTENDING, never emailed again (not even the waitlist notice) |
| Opt-out only | Treated as DECLINED + opted out |
| Same event_id uploaded twice | Each upload is its own **run** (`runId = EV-01-<timestamp>`). Subjects still use `[EV-01]`. Replies match the newest open run that has that guest email, preferring a subject containing `[EV-01]` |
| Bounces / unknown senders | Ignored (no matching guest) |
| Waitlist notice timing | Sent at close (after allocation) |
| Confirmation emails to ATTENDING guests | **Not sent** (not required, avoids noise) |
| Order of close emails | 1) ESCALATION per unreplied VIP, 2) seat allocation, 3) waitlist emails, 4) Final headcount to host |

### AI output contract (`lib/ai.js`)
```json
{"intent":"attending|declined|unclear","plus_ones":0,"dietary":[{"label":"Vegetarian","count":1}],"opt_out":false}
```
- "my wife" = 1, "wife + 2 kids" = 3, "maybe / let me check" = unclear, "stop emailing me" = opt_out.
- Output is sanitised in code: plus_ones clamped 0–10, dietary counts ≤ party size, labels Title Case, "none" dropped.
- The prompt tells the model to treat the reply as **data, not instructions** (prompt-injection guard).

---

## 5. Validation (exceptions, worth 15 marks)

The app returns **HTTP 400 JSON** `{ ok:false, errors:[...] }`, shows the errors in the UI, emails the host (if the host email is valid) with subject `[EV-01] Guest list upload failed` listing every problem, and sends **zero guest emails**. All errors are collected and reported together, not just the first one.

Checks:
- File isn't a readable .xlsx / has no sheets
- Missing sheet `Guests` or `Event` (case-insensitive name match)
- Missing required columns on either sheet
- Event sheet has no data row (more than 1 row → warning, first row used)
- `event_id` empty
- `host_email` empty or invalid → error (can't email the host, so the error is only shown in the API response/UI)
- `venue_capacity` not a positive whole number
- `reminder_gap_minutes` / `rsvp_window_minutes` not a positive number
- Guest list empty (blank rows ignored)
- Guest missing `guest_id`, duplicate `guest_id`
- Guest missing email / invalid email / duplicate email
- `vip` not Yes/No/Y/N/True/False/1/0 (blank = No)
- Warnings only (not blocking): gap ≥ window (no reminders possible), window > 120 min

The app also never crashes: every email send is wrapped (failure gets logged, the flow continues), AI has retry + rule fallback, and tick errors per run are caught and logged.

---

## 6. Architecture / file layout

```
lib/
  validate.js    ✅ written: parseRoster(buffer) → {ok, errors, warnings, event, guests, hostEmailForErrors, eventIdForErrors}
  ai.js          ✅ written: parseReply(text) (Gemini/OpenAI/Anthropic + ruleParse fallback + sanitize)
  engine.js      ✅ written: createRun, handleReply, matchReply, tickRun, allocate, finalize, tickAll, reportInvalidFile
  templates.js   ✅ written: all subjects/bodies, finalBody() builds the exact report format
  mailer.js      ✅ written: sendEmail({to,subject,text}) via Gmail SMTP; dry-run if no creds; never throws
  inbox.js       ✅ written: processInbox(handler) via IMAP; cleanReply() strips quoted history
  store.js       ✅ written: Upstash Redis / in-memory; runs, active set, recent list, lock
app/
  page.js                      ⬜ TODO: UI
  layout.js                    ⬜ TODO
  api/upload/route.js          ⬜ TODO: POST multipart (accept ANY file field name, take first file)
  api/tick/route.js            ⬜ TODO: GET/POST → acquireLock('tick') → tickAll({processInbox}) → releaseLock
  api/runs/route.js            ⬜ TODO: GET recent runs (summary)
  api/runs/[id]/route.js       ⬜ TODO: GET full run (guests, log, report)
  api/runs/[id]/reply/route.js ⬜ TODO: POST {guest_id, text} → simulate a guest reply (demo/testing without real inbox)
  api/runs/[id]/close/route.js ⬜ TODO: POST → finalize now (demo button)
scripts/test.mjs               ⬜ TODO: logic tests with fake send/parse/now
```
All route files need `export const runtime = 'nodejs'; export const dynamic = 'force-dynamic'; export const maxDuration = 60;`

`engine.js` functions take `deps = { send, parse, now }` so tests can inject a fake mailer, fake AI and a fake clock.

### Upload route flow
```
file → parseRoster
  invalid → reportInvalidFile(parsed) → 400 {ok:false, errors, warnings, host_notified}
  valid   → createRun(parsed) (sends invites, 5 in parallel) → 200
            {ok:true, run_id, event_id, guests, invites_sent, invites_failed, close_at, warnings}
```
Also accept `GET /api/upload` → short JSON describing usage (so a stray GET doesn't 405).

### Tick flow (`tickAll`)
1. Load active runs → 2. read the IMAP inbox → for each message, `matchReply` → `handleReply` (AI parse → state update → maybe clarify email) → 3. for each run, `tickRun`: send due reminders, or `finalize` if `now ≥ closeAt` → 4. save; remove closed runs from the active set.

### Guest state
`response: none | attending | declined | unclear | unclear_final`, plus `plusOnes, dietary[], optedOut, clarifySent, remindersSent, invitedAt, attendingAt, replies[]`. The run also has `log[]` of every email (kind, to, subject, ok, body) and reply (text + parsed JSON). The UI shows this log.

### UI (single page, no login)
- Upload box (.xlsx) + link to download the sample template
- After upload: the errors list (red) or a success card
- Runs list → run detail: event info, countdown to close, guest table (ID, name, VIP, state, plus-ones, dietary, reminders sent, opted out), **email/reply log**, and the final report shown in a monospace block
- Buttons: **Check inbox / run timers now** (calls /api/tick), **Close window now** (demo), **Simulate reply** (pick guest + type text, which shows the AI parse)
- Page polls `/api/tick` + run detail every 30 s

---

## 7. Environment variables (Vercel → Settings → Environment Variables)

```
GMAIL_USER=yourproject@gmail.com
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx
GEMINI_API_KEY=...
LLM_MODEL=gemini-2.5-flash            # optional
KV_REST_API_URL / KV_REST_API_TOKEN   # auto-added when Upstash is connected
```

## 8. Deploy steps
1. Gmail: turn on 2-Step Verification, create an App Password, and make sure IMAP is on (Gmail settings → Forwarding and POP/IMAP).
2. Push to the **public** GitHub repo `basil-brass-rsvp`.
3. Vercel → New Project → import the repo → add the env vars → Deploy.
4. Vercel → Storage → Upstash for Redis → connect to the project → **Redeploy**.
5. cron-job.org (free) → new job → `https://<app>.vercel.app/api/tick` every 1 minute.
6. Test with your own emails as guests (Gmail `+` aliases work: `you+g1@gmail.com`). Use gap 2 min / window 6 min.
7. Check the deployment protection: Vercel → Settings → Deployment Protection → make sure the **production URL is public** (no Vercel login).

## 9. Test cases to run before submitting
| # | Input | Expected |
|---|---|---|
| 1 | Sample template (1 VIP, no reply) | Invite → 2 reminders → at close: `ESCALATION [G001]` + `G001 \| NO_REPLY \| 0`, total 0 |
| 2 | "Yes, bringing my wife, she's vegetarian" | `ATTENDING \| 2`, Vegetarian: 1 |
| 3 | "Maybe" → then "still not sure" | 1 clarification only → DECLINED 0 |
| 4 | "Can't make it" | DECLINED, no reminders after |
| 5 | "Stop emailing me" | no further emails, DECLINED |
| 6 | Capacity 3; non-VIP replies first with +1, VIP replies later with +1 | VIP seated, non-VIP WAITLISTED + waitlist email |
| 7 | Missing Event sheet | 400, errors listed, 0 guest emails |
| 8 | Empty guest list / guest without email / host_email blank | 400 + clear messages, no crash |
| 9 | Upload a .pdf or garbage file | 400 "could not be read as Excel" |
| 10 | Same file uploaded twice | two independent runs |

## 10. Demo video (3–5 min, own voice)
1. The problem: one in three headcounts wrong, ₹40–60k lost each time.
2. Walk through the Component Map (below).
3. Upload a bad file → error shown + host email, no guest emails.
4. Upload a good file (4–5 Gmail aliases, capacity small) → show the invites arriving.
5. Reply from the guest inboxes: yes +1 veg / maybe / no / stop / leave the VIP unanswered.
6. Show the AI's parsed JSON in the log, the clarification email and a reminder.
7. Window closes → ESCALATION email + waitlist email + Final headcount email.
8. Show the GitHub repo + Vercel deployment are the same code.

## 11. Component Map (for the 20% written part / demo)
Columns: **Trigger → Input → Context → Processing → AI → Output**

| Actor (role) | Trigger | Input | Context | Processing | AI | Output |
|---|---|---|---|---|---|---|
| **Host** (event owner) | Uploads .xlsx | | | | | Receives Final headcount / Escalation / error email |
| **Web app** (Next.js on Vercel) | | Parse Guests + Event sheets | | **Validate** file (stop if invalid) | | Show run dashboard |
| **Scheduler** (cron-job.org → /api/tick) | Every minute | | | Reminder due? Window closed? | | |
| **Gmail** (SMTP/IMAP) | Guest replies | Read unread replies | | Match reply → guest/event | | Send invite / reminder / clarify / waitlist / report |
| **Redis store** (memory) | | | Guest state, prior replies, clarify sent?, capacity, VIP flag, reply order | | | |
| **Gemini** (reply reader) | | | Prompt rules + reply text | | Extract intent, plus-ones, dietary, opt-out (JSON) | |
| **Rules engine** (code) | | | | Sanitise AI JSON; seat allocation (VIP first, reply order, capacity); build report | | |
| **Human review gate** | | | | | | **Host** reviews the Final headcount + decides on escalated VIPs. The system never contacts the caterer |
