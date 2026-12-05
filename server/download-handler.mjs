import { fetchReleaseObject } from "./neon-release-object.mjs";
import { releaseInfo } from "./release-info.mjs";
import { releaseManifest } from "./release-manifest.mjs";
import { validateReleaseManifest } from "./release-handler.mjs";
import { createArchiveProof } from "./release-archive.mjs";
import { ApiError } from "./personal-material.mjs";
import { authenticate, errorResponse, responseHeaders } from "./personal-http.mjs";

async function fetchArchive(origin, release, key, signal, fetchImpl) {
  const url = new URL(origin);
  if (url.origin !== origin || url.protocol !== "https:" || !/^fly-view-[a-z0-9-]+\.vercel\.app$/.test(url.hostname)) {
    throw new Error("Invalid release archive origin");
  }
  const response = await fetchImpl(new URL("/api/download", origin), {
    headers: { "x-fly-release-proof": createArchiveProof(key, release.sha256) },
    redirect: "error", signal, cache: "no-store"
  });
  if (response.status !== 200 || !response.body || response.headers.get("x-fly-release-sha256") !== release.sha256
      || response.headers.get("content-length") !== String(release.size)) {
    await response.body?.cancel();
    throw new Error("Release archive did not return the expected signed package");
  }
  return { size: release.size, stream: response.body };
}

export function createDownloadHandler({ env = process.env, readNeon = fetchReleaseObject, manifest = releaseManifest, fetchImpl = fetch } = {}) {
  return async (request) => {
    let headers = new Headers();
    try {
      headers = responseHeaders(request, env);
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      authenticate(request, env);
      const release = validateReleaseManifest(env.FLY_VIEW_RELEASE_JSON ? JSON.parse(env.FLY_VIEW_RELEASE_JSON) : manifest, env.FLY_VIEW_PUBLIC_ORIGIN);
      if (request.method !== "GET") throw new ApiError(405, "method_not_allowed", "不支持此操作。");
      const pathname = env.FLY_VIEW_APK_PATH || releaseInfo.pathname;
      if (!/^releases\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,160}\.apk$/.test(pathname)) throw new Error("Invalid release configuration");
      let result;
      let source = "neon";
      if (env.FLY_VIEW_APK_NEON_STORAGE) {
        // Limit the time to first headers without imposing a deadline on a
        // phone already streaming a valid package over a slow connection.
        const connection = new AbortController();
        const timer = setTimeout(() => connection.abort(), 12_000);
        try {
          result = await readNeon(JSON.parse(env.FLY_VIEW_APK_NEON_STORAGE), release,
            AbortSignal.any([request.signal, connection.signal]), fetchImpl);
        } catch {
          request.signal.throwIfAborted();
        } finally { clearTimeout(timer); }
      }
      if (!result && env.FLY_VIEW_APK_ARCHIVE_ORIGIN && env.FLY_VIEW_APK_ARCHIVE_KEY) {
        source = "archive";
        result = await fetchArchive(env.FLY_VIEW_APK_ARCHIVE_ORIGIN, release, env.FLY_VIEW_APK_ARCHIVE_KEY, request.signal, fetchImpl)
          .catch(() => null);
      }
      if (!result) throw new ApiError(503, "download_unavailable", "安装包暂时无法下载，请稍后重试。");
      headers.set("X-Fly-Release-Source", source);
      headers.set("Content-Type", "application/vnd.android.package-archive");
      headers.set("Content-Disposition", `attachment; filename="${pathname.slice("releases/".length)}"`);
      headers.set("Content-Length", String(result.size));
      headers.set("Accept-Ranges", "none");
      // Return the upstream stream directly. Buffering the APK would hit the
      // normal Function response limit and needlessly keep it in memory.
      return new Response(result.stream, { status: 200, headers });
    } catch (error) { return errorResponse(error, headers); }
  };
}
