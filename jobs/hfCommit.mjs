// One commit of a few files to a Hugging Face dataset over the Hub HTTP API (no SDK): preupload tells which files
// are stored through LFS (binary / .gitattributes, here daily.json.gz), those bytes are uploaded to the LFS endpoint
// first, then a single commit references every file. The token is only ever sent to huggingface.co (LFS upload
// URLs are pre-signed).
import { createHash } from 'node:crypto';

const HF = 'https://huggingface.co';
const TIMEOUT_MS = 120_000;

export async function commitFiles({ repoId, token, files, summary, description = '', fetchImpl = fetch, log = console.log }) {
  if (!token) throw new Error('HF write token missing');
  const repo = repoId.split('/').map(encodeURIComponent).join('/');
  const auth = { Authorization:`Bearer ${token}` };
  const call = async (url, init) => {
    const response = await fetchImpl(url, { ...init, signal:AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw Object.assign(new Error(`HF ${init.method} ${new URL(url).pathname.split('/').slice(-2).join('/')}: HTTP ${response.status} ${(await response.text().catch(() => '')).slice(0, 200)}`), { statusCode:response.status });
    return response;
  };
  const json = (body) => ({ method:'POST', headers:{ ...auth, 'Content-Type':'application/json' }, body:JSON.stringify(body) });

  const entries = files.map((file) => ({ path:file.path, content:Buffer.from(file.content), oid:createHash('sha256').update(file.content).digest('hex') }));
  const preupload = await (await call(`${HF}/api/datasets/${repo}/preupload/main`, json({ files:entries.map((entry) => ({ path:entry.path, size:entry.content.length, sample:entry.content.subarray(0, 512).toString('base64') })) }))).json();
  const modes = new Map(preupload.files.map((item) => [item.path, item.uploadMode]));
  const lfs = entries.filter((entry) => modes.get(entry.path) === 'lfs');

  if (lfs.length) {
    const batch = await (await call(`${HF}/datasets/${repo}.git/info/lfs/objects/batch`, {
      method:'POST', headers:{ ...auth, Accept:'application/vnd.git-lfs+json', 'Content-Type':'application/vnd.git-lfs+json' },
      body:JSON.stringify({ operation:'upload', transfers:['basic'], hash_algo:'sha256', ref:{ name:'main' }, objects:lfs.map((entry) => ({ oid:entry.oid, size:entry.content.length })) })
    })).json();
    for (const object of batch.objects || []) {
      if (object.error) throw new Error(`HF LFS ${object.oid.slice(0, 12)}: ${object.error.message}`);
      const entry = lfs.find((item) => item.oid === object.oid), upload = object.actions?.upload;
      if (!upload) { log(`hf: ${entry.path} already stored`); continue; }
      if (upload.header?.chunk_size) throw new Error(`HF LFS wants a multipart upload for ${entry.path} (${entry.content.length} bytes): not supported here`);
      await call(upload.href, { method:'PUT', headers:{ ...(upload.header || {}) }, body:entry.content });
      const verify = object.actions?.verify;
      if (verify) await call(verify.href, { method:'POST', headers:{ ...auth, ...(verify.header || {}), Accept:'application/vnd.git-lfs+json', 'Content-Type':'application/vnd.git-lfs+json' }, body:JSON.stringify({ oid:entry.oid, size:entry.content.length }) });
      log(`hf: uploaded ${entry.path} (${entry.content.length} bytes, lfs)`);
    }
  }

  const lines = [{ key:'header', value:{ summary, description } }, ...entries.map((entry) => modes.get(entry.path) === 'lfs'
    ? { key:'lfsFile', value:{ path:entry.path, algo:'sha256', oid:entry.oid, size:entry.content.length } }
    : { key:'file', value:{ path:entry.path, encoding:'base64', content:entry.content.toString('base64') } })];
  const result = await (await call(`${HF}/api/datasets/${repo}/commit/main`, { method:'POST', headers:{ ...auth, 'Content-Type':'application/x-ndjson' }, body:lines.map((line) => JSON.stringify(line)).join('\n') })).json();
  return { commit:result.commitOid ?? null, url:result.commitUrl ?? null, lfs:lfs.map((entry) => entry.path) };
}
