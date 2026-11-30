export function summarize(run) {
  return {
    id: run.id,
    event_id: run.event.event_id,
    event_name: run.event.event_name,
    status: run.status,
    createdAt: run.createdAt,
    closeAt: run.closeAt,
    guests: run.guests.length,
    replied: run.guests.filter((g) => g.response !== 'none').length,
  };
}
