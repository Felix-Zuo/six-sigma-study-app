import { createPostgresObjectStore } from "./postgres-object-store.mjs";
import { ApiError } from "./personal-material.mjs";

export function createPersonalObjectStore(options = {}) {
  const env = options.env ?? process.env;
  // A missing production or preview connection must never start a second history.
  if (!env.FLY_VIEW_DATABASE_URL) {
    throw new ApiError(503, "storage_unconfigured", "个人空间数据库暂未连接。设备上的学习记录会保留。");
  }
  return createPostgresObjectStore({ ...options, env });
}
