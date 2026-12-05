/** A Shanghai midnight or scheduled visibility boundary changes the public token. */
export function materialPollPeriod(now = Date.now()) {
  const local = new Date(now + 8 * 3600000);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const slot = minutes < 450 ? "overnight" : minutes < 990 ? "morning" : "afternoon";
  return local.toISOString().slice(0, 10) + "/" + slot + "\n";
}
