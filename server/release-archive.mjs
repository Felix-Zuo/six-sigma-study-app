import { createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

export function createArchiveProof(key, sha, timestamp = Date.now()) {
  if (!/^[a-f0-9]{64}$/.test(key) || !/^[a-f0-9]{64}$/.test(sha)) throw new Error("Invalid release key or digest");
  const sig = createHmac("sha256", Buffer.from(key, "hex")).update("fly-view-apk-v1:" + timestamp + ":" + sha).digest("hex");
  return timestamp + "." + sig;
}

// This isolated service only holds the package and its own read credential.
// Each proof authorizes one digest for two minutes; there is no remote fallback.
export function serveArchivedPackage(request, packages, { key = process.env.FLY_VIEW_APK_ARCHIVE_KEY,
  directory = path.join(process.cwd(), "server", "private-release"), now = Date.now() } = {}) {
  const headers = new Headers({ "Cache-Control":"private, no-store", "Vercel-CDN-Cache-Control":"no-store", "X-Content-Type-Options":"nosniff" });
  if (request.method !== "GET") return new Response(null, {status:405, headers});
  const proof = request.headers.get("x-fly-release-proof") || "";
  const match = /^(\d{13})\.[a-f0-9]{64}$/.exec(proof);
  if (!match || !/^[a-f0-9]{64}$/.test(key || "") || Math.abs(now - Number(match[1])) > 120000) {
    return new Response(null, {status:401, headers});
  }
  const manifests = Array.isArray(packages) ? packages : [packages];
  const manifest = manifests.find(entry => timingSafeEqual(Buffer.from(proof),
    Buffer.from(createArchiveProof(key, entry.sha256, Number(match[1])))));
  if (!manifest) return new Response(null, {status:401, headers});
  headers.set("Content-Type", "application/vnd.android.package-archive");
  headers.set("Content-Length", String(manifest.size));
  headers.set("x-fly-release-sha256", manifest.sha256);
  // Assemble immutable chunks under backpressure, closing each file in turn.
  const body = Readable.from((async function* () {
    for (const basename of manifest.parts) yield* createReadStream(path.join(directory, basename), {signal:request.signal});
  })());
  return new Response(Readable.toWeb(body), {status:200, headers});
}
