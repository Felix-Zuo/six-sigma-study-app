import { AwsClient } from 'aws4fetch';

const shaPattern = /^[a-f0-9]{64}$/;
export const releaseObjectKey = sha256 => {
  if (!shaPattern.test(sha256)) throw new Error('Invalid release digest');
  return 'releases/sha256/' + sha256 + '.apk';
};

// Only server-generated keys are accepted. Never forward pairing credentials
// or let an environment typo send an S3 signature to a different host.
export function createReleaseObjectClient(config, fetchImpl = fetch) {
  const { endpoint, region, bucket, accessKeyId, secretAccessKey } = config;
  if (typeof region !== 'string' || !/^[a-z]{2}(?:-[a-z]+)+-[0-9]+$/.test(region)
      || typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('Invalid release storage configuration');
  const host = new URL(endpoint);
  if (host.origin !== endpoint || host.protocol !== 'https:' || host.port
      || !/^br-[a-z0-9-]+\.storage\.(?:c-\d+\.)?[a-z0-9-]+\.aws\.neon\.tech$/.test(host.hostname)
      || !host.hostname.endsWith('.' + region + '.aws.neon.tech')) throw new Error('Invalid Neon storage origin');
  const signer = new AwsClient({ accessKeyId, secretAccessKey, region, service: 's3', retries: 0 });
  return async (method, sha256, { headers, signal, body } = {}) => {
    const url = new URL('/' + bucket + '/' + releaseObjectKey(sha256), endpoint);
    const request = await signer.sign(url, { method, headers, body, signal, cache: 'no-store', redirect: 'error' });
    return fetchImpl(request);
  };
}

const partBytes = 4 * 1024 * 1024;

export async function fetchReleaseObject(config, release, signal, fetchImpl = fetch) {
  const send = createReleaseObjectClient(config, fetchImpl);
  const controller = new AbortController();
  const lifetime = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  const ranged = release.size > partBytes;

  async function open(start) {
    const end = Math.min(release.size, start + partBytes) - 1;
    const response = await send('GET', release.sha256, {
      signal: AbortSignal.any([lifetime, AbortSignal.timeout(45000)]),
      headers: ranged ? {range:'bytes=' + start + '-' + end} : {}
    });
    if (response.status !== (ranged ? 206 : 200) || !response.body
        || response.headers.get('content-length') !== String(end - start + 1)
        || response.headers.get('x-amz-meta-sha256') !== release.sha256
        || (ranged && response.headers.get('content-range') !== 'bytes ' + start + '-' + end + '/' + release.size)) {
      await response.body?.cancel();
      throw new Error('Private object did not match the release');
    }
    return response;
  }

  let first = await open(0);
  if (!ranged) return {size:release.size,stream:first.body};
  // Long single transfers can be cut short upstream. Read a bounded part
  // before emitting it so a retry cannot repeat any bytes already sent.
  let offset = 0;
  const stream = new ReadableStream({
    async pull(output) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          lifetime.throwIfAborted();
          const response = first ?? await open(offset);
          first = null;
          const block = new Uint8Array(await response.arrayBuffer());
          if (block.byteLength !== Math.min(partBytes, release.size - offset)) throw new Error('Incomplete private object part');
          output.enqueue(block);
          offset += block.byteLength;
          if (offset === release.size) output.close();
          return;
        } catch {
          if (lifetime.aborted || attempt === 2) {
            controller.abort();
            output.error(new Error('Private release transfer interrupted'));
            return;
          }
        }
      }
    },
    async cancel() {controller.abort(); await first?.body?.cancel().catch(() => {});}
  }, {highWaterMark:0});
  return {size:release.size,stream};
}
