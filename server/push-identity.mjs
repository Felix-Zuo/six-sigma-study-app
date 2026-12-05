import { ApiError } from "./personal-material.mjs";

const activePath = "web-push-recovery/identity-v1.json";
const recoveryRoot = "web-push-recovery/v1/";
const missing = err => err instanceof ApiError && err.code === "storage_unrecovered";

function recoveryStore(base) {
  const path = key => {
    if (!key.startsWith("web-push/")) throw new Error("Invalid push recovery path");
    return recoveryRoot + key.slice("web-push/".length);
  };
  return {
    recoveryIdentity: true,
    readJson: key => base.readJson(path(key)),
    createJson: (key, value) => base.createJson(path(key), value),
    replaceJson: (key, value, etag) => base.replaceJson(path(key), value, etag)
  };
}

/** A confirmed migration gap can start a new identity, without claiming the
 * old key, registry, tickets, receipts or delivery deduplication objects. */
export async function selectPushIdentity(base, env, { activate = false } = {}) {
  if (env.FLY_VIEW_PUSH_IDENTITY !== "recovery-v1") return base;
  const active = await base.readJson(activePath);
  if (active) {
    if (active.value?.identity !== "recovery-v1") throw new Error("Invalid private push identity selection");
    return recoveryStore(base);
  }
  let gap = false;
  const inspect = async path => {
    try { return await base.readJson(path); }
    catch (err) { if (!missing(err)) throw err; gap = true; return null; }
  };
  const [identity, registry] = await Promise.all([inspect("web-push/vapid.json"), inspect("web-push/subscriptions.json")]);
  if (!gap && (identity || !registry)) return base;
  // Only an authenticated opening of the setup link pins the decision.
  if (activate) {
    const choice = await base.createJson(activePath, { identity: "recovery-v1" });
    if (choice.value?.identity !== "recovery-v1") throw new Error("Invalid private push identity selection");
  }
  return recoveryStore(base);
}
