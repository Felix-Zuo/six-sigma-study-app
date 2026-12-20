// Opt in explicitly. Old apps can still request reports during ordinary sync,
// and the production queue can contain messages sent before cancellation.
export const dailyTasksEnabled = env => env.FLY_VIEW_DAILY_TASKS === 'enabled';

// Shanghai is UTC+08:00 year-round. Release by the dated slot even if the
// desktop that authored tomorrow's lesson is asleep when the alarm rings.
export function deliveryTime(id) {
  const m = /^daily-(reading|report)-(\d{4}-\d\d-\d\d)$/.exec(id);
  if (!m) return null;
  const ms = Date.parse(`${m[2]}T${m[1] === "reading" ? "07:30" : "16:30"}:00+08:00`);
  return Number.isFinite(ms) ? ms : null;
}
export function released(material, now = Date.now()) {
  const when = deliveryTime(material.id);
  return when === null || when <= now || Boolean(material.deletedAt);
}
