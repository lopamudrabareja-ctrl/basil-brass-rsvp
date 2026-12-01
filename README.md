# Basil & Brass RSVP Agent

Live app: https://basil-brass-rsvp-chi.vercel.app

An agent that runs an event's RSVP by email, end to end. The host uploads one Excel guest list. The app invites every guest, reads free-text replies with Gemini, sends reminders and one clarification, seats people with plain code (not AI), and emails the host a final headcount.

## The problem it solves
Planners chase RSVPs across email, WhatsApp and spreadsheets, then must give a caterer a final headcount by a deadline. Guests reply in free text ("yes, bringing my wife, she's vegetarian"), VIPs go quiet, capacity is tight, and a wrong count costs money or leaves someone without a seat. Most RSVP tools collect responses and stop; this one produces the decision (who is seated, who is waitlisted, what to tell the caterer).

## How it works
Excel in -> invites out -> guests reply -> Gemini reads each reply -> code applies the rules -> host gets one clean report.

- **Validation first.** A broken file returns HTTP 400 with every problem listed, emails the host (when the host email is valid), and sends nothing to guests.
- **AI reads, code decides.** Gemini returns `{intent, plus_ones, dietary, opt_out}`; the output is sanitised. If the AI fails, a rule-based fallback runs, so the app never crashes. Seat allocation, reminders and the report are deterministic code.
- **Rules implemented:** one invite per guest; max 2 reminders before close; none to guests who declined or opted out; exactly one clarification for "maybe"; plus-ones take seats; over capacity -> VIPs first, then reply order, rest WAITLISTED with a waitlist email; an unanswered VIP triggers `[EV-01] ESCALATION [G004]` to the host; only guests and the host are ever emailed (never the caterer); every subject starts with `[EVENT_ID]`.
- **Final email:** subject `[EV-01] Final headcount`, one `ID | STATUS | seats` line per guest in roster order, `Total headcount`, and a dietary summary of seated guests.

## Host tools beyond the brief (manual, never change the graded emails)
- **Needs attention:** VIPs not replied, unclear replies, allergies called out separately, opt-outs, failed sends.
- **Catering planner:** confirmed vs pending seats and a suggested guarantee from an adjustable show-up rate.
- **Cancel a seat / promote from the waitlist** after close (host-triggered; sends an updated headcount and tells the promoted guest).
- **CSV export** of the final report.

## Build vs buy
- **Built (the core differentiator):** understanding free-text replies safely, the seating rules, the host report, and the guardrails around them.
- **Bought / rented (standard plumbing):** hosting (Vercel), storage (Neon Postgres), email transport (Gmail SMTP/IMAP), the language model (Gemini) and the scheduler (cron-job.org). None of these is what a host comes for, and each can be swapped cheaply (for example Resend for sending, a different LLM behind `lib/ai.js`).
- **Known trade-off:** Gmail app passwords are the most fragile part. For production, send through a transactional provider such as Resend and keep Gmail only for reading replies.

## Guardrails (accuracy first)
- Invalid files are rejected with every problem listed; nothing is sent to guests. Odd-but-valid files (different header spelling, numeric ids, TRUE/Y/1 for VIP) are accepted.
- AI output is sanitised in code: plus-ones are capped, dietary counts cannot exceed the party, labels are normalised, and the reply is treated as data, never as instructions.
- If the AI is down, a keyword fallback keeps the run going and flags those replies for the host to double-check.
- Seating is deterministic code: VIPs first, then reply order (ties broken by arrival order), skipping parties that do not fit.
- A failed invite is retried (up to 3 times), no reminder goes out before the invite has landed, and a run is saved before any email is sent so a timeout never loses it.
- Nobody who declined or opted out is emailed again; at most 2 reminders; exactly one clarification.

## Trust principles
| Principle | What the app does |
|---|---|
| Predictable | The invite tells guests about the reminders and what "no reply" means. The host sees every state and countdown. |
| Honest | Each reading shows its source (Gemini or backup reader); backup readings are flagged. No fake confidence. |
| Verifiable | The activity log shows every email and reply, the AI's JSON and the exact words it based its answer on. |
| Responsive | The "Needs attention" panel surfaces VIPs, unclear replies, allergies and failures for a human. The system never contacts the caterer. |
| Recoverable | After close the host can cancel a seat or promote a waitlisted guest (with an updated headcount), and export a CSV. |

## Stack
Next.js 15 (App Router) on Vercel, **Neon (Postgres)** for all runs, guests, email logs and reports (schema in `db/schema.sql`, created automatically), Gmail SMTP/IMAP, Gemini. Upstash Redis and in-memory storage remain as fallbacks if Neon is not configured. `GET /api/tick` does all timed work (reply polling, reminders, closing) and is called every minute by cron-job.org; the dashboard also polls it while open.

## Run it
```
npm install
npm test        # logic tests with fake mail, AI and clock
npm run build
```
Env vars: `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `GEMINI_API_KEY`, and `DATABASE_URL` (added by the Neon integration in Vercel). Optional fallback: `KV_REST_API_URL` / `KV_REST_API_TOKEN` (Upstash). Without mail credentials it runs in dry-run mode.
