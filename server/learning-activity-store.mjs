import { ApiError } from "./personal-material.mjs";
import { activityDay, activityDeviceId, activityDigest, validateLearningActivity, summarizeLearningActivity } from "./learning-activity-schema.mjs";
export { createPersonalObjectStore as createLearningActivityStore } from "./personal-object-store.mjs";

const legacy = "learning-activity/";
const recovery = "learning-activity/recovery-v1/";
const isGap = error => error instanceof ApiError && error.code === "storage_unrecovered";
const corrupt = () => new ApiError(503, "activity_corrupt", "学习统计分区不一致，不能据此生成日报。");
const busy = () => new ApiError(503, "activity_busy", "学习统计正在同步，请稍后重试。");
const gap = Symbol("archived contents unknown");

function decreased(previous, next) {
  return previous.observedThroughAt > next.observedThroughAt
    || ["contactSeconds", "visibleEnglishWordPositions", "englishArticleCount", "englishChapterCount"].some(key => next.reading[key] < previous.reading[key])
    || ["word", "phrase"].some(kind => ["again", "fuzzy", "remembered"].some(key => next.reviews[kind][key] < previous.reviews[kind][key]));
}

export function createLearningActivityRepository(store, clock = () => new Date()) {
  async function read(pathname) {
    try { return await store.readJson(pathname); }
    catch (error) { if (isGap(error)) return gap; throw error; }
  }

  // Real devices can continue syncing even if we only recovered the name of
  // an older object. The missing object remains untouched and independently restorable.
  async function write(relative, merge) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const [original, replacement] = await Promise.all([
        read(legacy + relative), store.readJson(recovery + relative)
      ]);
      const useRecovery = original === gap || Boolean(replacement);
      const pathname = (useRecovery ? recovery : legacy) + relative;
      const target = useRecovery ? replacement : original;
      const records = [original, replacement].filter(record => record && record !== gap).map(record => record.value);
      const { value, result } = merge(records);
      if (!value) return result;
      try {
        const saved = target ? await store.replaceJson(pathname, value, target.etag) : await store.createJson(pathname, value);
        if (saved.created || saved.replaced) return result;
      } catch (error) {
        if (useRecovery || !isGap(error)) throw error;
      }
    }
    throw busy();
  }

  function mergeDaily(records, deviceId, day) {
    const envelopes = records.map(value => {
      const snapshot = validateLearningActivity(value.snapshot, clock());
      if (snapshot.deviceId !== deviceId || snapshot.day !== day) throw corrupt();
      return { snapshot, receivedAt: value.receivedAt };
    }).sort((a, b) => a.snapshot.revision - b.snapshot.revision);
    for (let i = 1; i < envelopes.length; i++) {
      const previous = envelopes[i - 1].snapshot, next = envelopes[i].snapshot;
      if (previous.collectionStartedAt !== next.collectionStartedAt || decreased(previous, next)
        || (next.revision === previous.revision && activityDigest(previous) !== activityDigest(next))) throw corrupt();
    }
    return envelopes.at(-1);
  }

  async function register(snapshot) {
    const { deviceId, collectionStartedAt, observedThroughAt } = snapshot;
    await write("devices/" + deviceId + ".json", records => {
      if (records.some(row => row.deviceId !== deviceId || row.collectionStartedAt !== collectionStartedAt)) {
        throw new ApiError(409, "activity_device_conflict", "设备采集标识发生冲突，本机统计已保留。");
      }
      if (records.some(row => row.lastObservedAt >= observedThroughAt)) return {};
      return { value: { deviceId, collectionStartedAt, lastObservedAt: observedThroughAt } };
    });
  }

  // Read legacy and subsequent observations together. Only an explicit migration
  // marker can be skipped; normal storage failures must remain unavailable.
  async function groups(relativePrefix) {
    const prefixes = [legacy + relativePrefix, recovery + relativePrefix];
    const listings = await Promise.all(prefixes.map(prefix => store.listPaths(prefix)));
    const entries = listings.flatMap((paths, index) => paths.map(pathname => {
      const name = pathname.slice(prefixes[index].length);
      if (!pathname.startsWith(prefixes[index]) || !name.endsWith(".json")) throw corrupt();
      return { pathname, deviceId: activityDeviceId(name.slice(0, -5)) };
    }));
    const grouped = new Map();
    for (let i = 0; i < entries.length; i += 8) {
      await Promise.all(entries.slice(i, i + 8).map(async ({ pathname, deviceId }) => {
        const object = await read(pathname);
        if (!object) throw new ApiError(503, "activity_incomplete", "部分学习统计暂不可读，不能报告为零。");
        const group = grouped.get(deviceId) || { records: [], missing: false };
        if (object === gap) group.missing = true;
        else group.records.push(object.value);
        grouped.set(deviceId, group);
      }));
    }
    return grouped;
  }

  return {
    async put(input) {
      const snapshot = validateLearningActivity(input, clock());
      const { day, deviceId, revision } = snapshot;
      await register(snapshot);
      return write("daily/" + day + "/" + deviceId + ".json", records => {
        const prior = mergeDaily(records, deviceId, day)?.snapshot;
        const result = { deviceId, day, acceptedRevision: revision, currentRevision: Math.max(revision, prior?.revision || 0), idempotent: Boolean(prior && prior.revision >= revision) };
        if (prior) {
          if (prior.collectionStartedAt !== snapshot.collectionStartedAt) throw corrupt();
          if (prior.revision === revision && activityDigest(prior) !== activityDigest(snapshot)) {
            throw new ApiError(409, "activity_conflict", "同一设备统计版本内容不同，本机统计已保留。");
          }
          if (prior.revision >= revision) return { result };
          if (decreased(prior, snapshot)) throw new ApiError(409, "activity_regression", "学习统计计数不能回退，请保留本机记录并检查设备。");
        }
        return { value: { snapshot, receivedAt: clock().toISOString() }, result };
      });
    },

    async get(day) {
      activityDay(day);
      const [daily, registrations] = await Promise.all([groups("daily/" + day + "/"), groups("devices/")]);
      const devices = [], known = new Map(), unknown = new Set();
      let earlierObservations = 0;
      for (const [deviceId, { records, missing }] of registrations) {
        for (const row of records) {
          const prior = known.get(deviceId);
          if (row.deviceId !== deviceId || (prior && prior.collectionStartedAt !== row.collectionStartedAt)) throw corrupt();
          if (!prior || row.lastObservedAt > prior.lastObservedAt) known.set(deviceId, row);
        }
        if (missing && !records.length) unknown.add(deviceId);
      }
      for (const [deviceId, { records, missing }] of daily) {
        // A real earlier receipt is useful evidence up to its own timestamp.
        // It never fills the legacy marker or acknowledges the missing device day.
        if (missing) {
          const earlier = await store.readJson("learning-activity/prior-evidence/daily/" + day + "/" + deviceId + ".json");
          if (earlier) {
            if (!records.length) earlierObservations++;
            records.push(earlier.value);
          }
        }
        const newest = mergeDaily(records, deviceId, day);
        if (newest) {
          devices.push(newest);
          const { collectionStartedAt, observedThroughAt } = newest.snapshot;
          const registry = known.get(deviceId);
          if (registry && registry.collectionStartedAt !== collectionStartedAt) throw corrupt();
          if (!registry) known.set(deviceId, { deviceId, collectionStartedAt, lastObservedAt: observedThroughAt });
          unknown.delete(deviceId);
        } else if (missing) unknown.add(deviceId);
      }
      devices.sort((a, b) => a.snapshot.deviceId.localeCompare(b.snapshot.deviceId));
      const summary = summarizeLearningActivity(day, devices, [...known.values()], clock());
      for (const deviceId of unknown) {
        if (!summary.missingDevices.some(device => device.deviceId === deviceId)) {
          summary.missingDevices.push(known.get(deviceId) || { deviceId, collectionStartedAt: null, lastObservedAt: null });
        }
      }
      summary.missingDevices.sort((a, b) => a.deviceId.localeCompare(b.deviceId));
      summary.coverage.knownDeviceCount = new Set([...known.keys(), ...unknown]).size;
      if (earlierObservations) summary.coverage.earlierObservations = earlierObservations;
      return summary;
    }
  };
}
