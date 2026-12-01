-- Neon (Postgres) schema. Created automatically on first use by lib/store.js; kept here for reference.
CREATE TABLE IF NOT EXISTS rsvp_runs (
  id          text PRIMARY KEY,          -- e.g. EV-01-mx4abc12
  event_id    text NOT NULL,             -- e.g. EV-01
  status      text NOT NULL,             -- open | closing | closed
  active      boolean NOT NULL DEFAULT true,
  created_at  bigint NOT NULL,           -- epoch ms
  data        jsonb NOT NULL,            -- guests, replies, email log, final report
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rsvp_runs_active_idx ON rsvp_runs (active) WHERE active;
CREATE INDEX IF NOT EXISTS rsvp_runs_created_idx ON rsvp_runs (created_at DESC);

-- Simple expiring lock so overlapping scheduler ticks never double-send emails.
CREATE TABLE IF NOT EXISTS rsvp_locks (
  name        text PRIMARY KEY,
  expires_at  timestamptz NOT NULL
);
