import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';

// Public upstream artifacts are pinned independently of moving release/model branches.
export const MODEL = Object.freeze({
  repository: 'Qwen/Qwen3-4B-GGUF', revision: 'bc640142c66e1fdd12af0bd68f40445458f3869b',
  name: 'Qwen3-4B-Q4_K_M.gguf', size: 2497280256,
  sha256: '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5',
  url: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/bc640142c66e1fdd12af0bd68f40445458f3869b/Qwen3-4B-Q4_K_M.gguf?download=1',
});
export const RUNTIMES = Object.freeze({
  linux: { name: 'llama-b12900-bin-ubuntu-x64.tar.gz', size: 23627829, sha256: 'a2030e4080284c345ff31209ca4db1221ff31c3e9fa418a326f5740682d73ed2' },
  win32: { name: 'llama-b12900-bin-win-cpu-x64.zip', size: 25441198, sha256: 'a42bf47b04636cc41a7bde6f3c8da2ce42435d8d8f5403123dc172aaf64316cc' },
});
export async function verifyFile(filename, expected) {
  const stat = await fsp.stat(filename).catch(() => null);
  if (!stat?.isFile() || stat.size !== expected.size) return false;
  const hash = createHash('sha256'); for await (const chunk of fs.createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex') === expected.sha256;
}
export async function downloadVerified(url, filename, expected, { fetchImpl = fetch, signal, ranged = process.platform === 'win32' } = {}) {
  if (await verifyFile(filename, expected)) return;
  const partial = `${filename}.part`, hash = createHash('sha256'); let bytes = 0;
  const output = await fsp.open(partial, 'w', 0o600);
  try {
    if (ranged && expected.size > 128 * 1024 * 1024) {
      // Small bounded ranges avoid proxies buffering a multi-gigabyte response before streaming.
      const step = 8 * 1024 * 1024;
      for (let offset = 0; offset < expected.size; offset += 4 * step) {
        const parts = await Promise.all(Array.from({ length: 4 }, (_, i) => offset + i * step).filter(start => start < expected.size).map(async start => {
          const end = Math.min(expected.size - 1, start + step - 1);
          const response = await fetchImpl(url, { signal, redirect: 'follow', headers: { Range: `bytes=${start}-${end}` } });
          if (response.status !== 206 || response.headers.get('content-range') !== `bytes ${start}-${end}/${expected.size}`) throw new Error('public_artifact_range_failed');
          let length = 0; const chunks = [];
          if (!response.body) throw new Error('public_artifact_range_failed');
          for await (const chunk of response.body) { length += chunk.length; if (length > end - start + 1) throw new Error('public_artifact_size_mismatch'); chunks.push(chunk); }
          if (length !== end - start + 1) throw new Error('public_artifact_size_mismatch');
          return Buffer.concat(chunks);
        }));
        for (const chunk of parts) { bytes += chunk.length; hash.update(chunk); await output.writeFile(chunk); }
      }
    } else {
      const response = await fetchImpl(url, { signal, redirect: 'follow', headers: { Accept: 'application/octet-stream' } });
      if (!response.ok || !response.body) throw new Error('public_artifact_download_failed');
      for await (const chunk of response.body) {
        bytes += chunk.length; if (bytes > expected.size) throw new Error('public_artifact_size_mismatch');
        hash.update(chunk); await output.writeFile(chunk);
      }
    }
    if (bytes !== expected.size || hash.digest('hex') !== expected.sha256) throw new Error('public_artifact_checksum_mismatch');
    await output.sync();
  } catch (error) { await output.close(); await fsp.unlink(partial).catch(() => {}); throw error; }
  await output.close(); await fsp.rename(partial, filename);
}
export function childEnvironment(directory) {
  const allowed = ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'LANG'];
  const env = Object.fromEntries(allowed.filter(key => typeof process.env[key] === 'string').map(key => [key, process.env[key]]));
  env.LD_LIBRARY_PATH = directory; return env;
}
async function findServer(directory) {
  for (const entry of await fsp.readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isFile() && /^(?:llama-server|llama-server\.exe)$/.test(entry.name)) return target;
    if (entry.isDirectory()) { const found = await findServer(target); if (found) return found; }
  }
  return null;
}
export async function prepareRuntime(directory, { platform = process.platform, signal = AbortSignal.timeout(8 * 60_000), progress = () => {} } = {}) {
  const runtime = RUNTIMES[platform]; if (!runtime || process.arch !== 'x64') throw new Error('unsupported_runtime');
  await fsp.mkdir(directory, { recursive: true, mode: 0o700 });
  const archive = path.join(directory, runtime.name), binaryDirectory = path.join(directory, 'binary');
  progress('runtime_download');
  await downloadVerified(`https://github.com/ggml-org/llama.cpp/releases/download/b12900/${runtime.name}`, archive, runtime, { signal });
  await fsp.mkdir(binaryDirectory, { recursive: true, mode: 0o700 });
  // Extract only a checksum-verified official release. Never use a shell or execute downloaded scripts.
  await new Promise((resolve, reject) => {
    const child = spawn('tar', ['-xf', archive, '-C', binaryDirectory], { windowsHide: true, stdio: 'ignore', env: childEnvironment(binaryDirectory), signal });
    child.once('error', () => reject(new Error('runtime_extract_failed')));
    child.once('exit', code => code === 0 ? resolve() : reject(new Error('runtime_extract_failed')));
  });
  const server = await findServer(binaryDirectory); if (!server) throw new Error('runtime_binary_missing');
  const model = path.join(directory, MODEL.name); progress('model_download'); await downloadVerified(MODEL.url, model, MODEL, { signal });
  progress('artifacts_verified');
  return { server, model };
}
