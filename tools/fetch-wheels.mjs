/**
 * 直接从 PyPI 取 wheel 直链下载（绕开 pip 的慢速下载），供离线安装。
 * 用法：node tools/fetch-wheels.mjs [目标目录]
 */
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(process.argv[2] || 'tools/asr-wheels');
const PY_TAG = 'cp312';
const PLAT = ['win_amd64', 'win32', 'none-any'];

// faster-whisper 的依赖树（含传递依赖），只挑 Windows + cp312 能用的
const PKGS = [
  ['faster-whisper', /^1\./],
  ['ctranslate2', /^4\./],
  ['tokenizers', /^0\./],
  ['onnxruntime', /^1\./],
  ['av', /^\d+\./],
  // 用 0.2x：依赖最简单（不需要 click/httpx2/hf-xet 那一串）
  ['huggingface-hub', /^0\.(2[4-9]|[3-9]\d)\./],
  ['filelock', /^\d+\./],
  ['fsspec', /^\d+\./],
  ['packaging', /^\d+\./],
  ['PyYAML', /^\d+\./],
  ['requests', /^\d+\./],
  ['urllib3', /^\d+\./],
  ['certifi', /^\d+\./],
  ['charset-normalizer', /^\d+\./],
  ['idna', /^\d+\./],
  ['tqdm', /^\d+\./],
  ['colorama', /^\d+\./],
  ['typing-extensions', /^\d+\./],
  ['coloredlogs', /^\d+\./],
  ['humanfriendly', /^\d+\./],
  ['pyreadline3', /^\d+\./],
  ['flatbuffers', /^\d+\./],
  ['numpy', /^\d+\./],
  ['protobuf', /^\d+\./],
  ['sympy', /^1\./],
  ['mpmath', /^\d+\./],
  ['setuptools', /^\d+\./],
];

const norm = (s) => s.replace(/[-_.]+/g, '-').toLowerCase();

function pickWheel(files) {
  const wheels = files.filter((f) => f.filename.endsWith('.whl'));
  const score = (f) => {
    const n = f.filename;
    if (n.includes('cp312-cp312-win_amd64')) return 100;
    if (n.includes('cp312-abi3-win_amd64')) return 90;
    if (n.includes('cp312-none-win_amd64')) return 80;
    if (n.includes('py3-none-any')) return 60;
    if (n.includes('py2.py3-none-any')) return 55;
    if (n.includes('cp312-cp312-win32')) return 40;
    return 0;
  };
  return wheels.map((f) => ({ f, s: score(f) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0]?.f || null;
}

async function pkgFiles(name) {
  const r = await fetch(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`, {
    signal: AbortSignal.timeout(30000),
    headers: { 'user-agent': 'daze-player-build' },
  });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json();
}

async function choose(name, versionRe) {
  const data = await pkgFiles(name);
  const releases = data.releases || {};
  const versions = Object.keys(releases)
    .filter((v) => versionRe.test(v) && !/a|b|rc|dev/i.test(v))
    .sort((a, b) => {
      const pa = a.split('.').map(Number);
      const pb = b.split('.').map(Number);
      for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
        const d = (pb[i] || 0) - (pa[i] || 0);
        if (d) return d;
      }
      return 0;
    });
  for (const v of versions) {
    const w = pickWheel(releases[v] || []);
    if (w) return { name, version: v, url: w.url, filename: w.filename, size: w.size };
  }
  return null;
}

async function download(item) {
  const dest = path.join(DIR, item.filename);
  if (fs.existsSync(dest) && fs.statSync(dest).size === item.size) {
    console.log(`  = ${item.filename}（已存在）`);
    return;
  }
  const t0 = Date.now();
  const r = await fetch(item.url, { signal: AbortSignal.timeout(300000) });
  if (!r.ok) throw new Error(`${item.filename}: HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(dest, buf);
  const secs = Math.max(0.1, (Date.now() - t0) / 1000);
  console.log(`  ↓ ${item.filename} ${(buf.length / 1048576).toFixed(1)}MB ${(buf.length / 1048576 / secs).toFixed(1)}MB/s`);
}

async function main() {
  fs.mkdirSync(DIR, { recursive: true });
  const picked = [];
  for (const [name, re] of PKGS) {
    try {
      const item = await choose(name, re);
      if (item) picked.push(item);
      else console.log(`  ! ${name}: 没找到匹配的 wheel`);
    } catch (e) {
      console.log(`  ! ${name}: ${e.message}`);
    }
  }
  console.log(`\n共 ${picked.length} 个包，开始下载到 ${DIR}\n`);
  for (const item of picked) {
    try {
      await download(item);
    } catch (e) {
      console.log(`  ✗ ${item.name}: ${e.message}`);
    }
  }
  const total = fs.readdirSync(DIR).filter((f) => f.endsWith('.whl')).length;
  const size = fs.readdirSync(DIR).filter((f) => f.endsWith('.whl'))
    .reduce((s, f) => s + fs.statSync(path.join(DIR, f)).size, 0);
  console.log(`\n完成：${total} 个 wheel，合计 ${(size / 1048576).toFixed(0)} MB`);
}

main().catch((e) => {
  console.error('失败：', e.message);
  process.exit(1);
});
