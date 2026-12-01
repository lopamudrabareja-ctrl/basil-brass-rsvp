// Email subjects and bodies. Every subject starts with [EVENT_ID].
export const subject = (eventId, rest) => `[${eventId}] ${rest}`;

const footer = `\n\nIf you'd prefer not to receive any more emails about this event, just reply "stop".\n\nBasil & Brass Events`;

export const inviteBody = (ev, g) => `Hi ${g.name},

You're invited to ${ev.event_name}.

Please reply to this email and tell us:
1. Will you be attending? (yes / no)
2. Are you bringing anyone? If so, how many people?
3. Any dietary requirements (for you or your guests)?

Good to know: if we don't hear from you we'll send at most two reminders, and if there is still no reply when the RSVP window closes you'll be recorded as "no reply".${footer}`;

export const reminderBody = (ev, g) => `Hi ${g.name},

We haven't heard back from you yet about ${ev.event_name}.

Please reply to let us know:
1. Will you be attending? (yes / no)
2. Are you bringing anyone? If so, how many?
3. Any dietary requirements?${footer}`;

export const clarifyBody = (ev, g) => `Hi ${g.name},

Thanks for your reply. We couldn't tell for sure whether you'll be joining us at ${ev.event_name}.

Could you reply with a clear YES or NO, how many people you're bringing (if any), and any dietary requirements?

If we don't get a clear answer before the RSVP window closes, we'll have to count you as not attending.${footer}`;

export const waitlistBody = (ev, g) => `Hi ${g.name},

Thank you for replying to ${ev.event_name}. The venue has reached its capacity, so you are on the WAITLIST and do not have a confirmed seat at the moment.

We'll let you know if a seat becomes available.

Basil & Brass Events`;

export const promotedBody = (ev, g) => `Hi ${g.name},

Good news: a seat has opened up for ${ev.event_name} and you are now CONFIRMED.

We look forward to seeing you there.

Basil & Brass Events`;

export const escalationBody = (ev, g) => `VIP guest has not replied.

Event: ${ev.event_id} - ${ev.event_name}
Guest: ${g.guest_id} - ${g.name} (${g.email})

This VIP did not reply before the RSVP window closed. They have NOT been counted in the final headcount. Please decide whether to follow up personally.`;

export function finalBody(ev, report) {
  const lines = report.lines.map((l) => `${l.guest_id} | ${l.status} | ${l.count}`).join('\n');
  const diet = Object.entries(report.dietary);
  const dietText = diet.length ? diet.sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join('\n') : 'None';
  return `${lines}

Total headcount: ${report.total}

Dietary requirements:
${dietText}`;
}

export const invalidFileBody = (errors) => `Your guest list could not be processed, so NO emails have been sent to guests.

Please fix the following and upload the file again:
${errors.map((e) => `- ${e}`).join('\n')}

Basil & Brass RSVP system`;
