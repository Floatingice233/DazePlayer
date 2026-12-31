/**
 * 发布新版本：
 *   node tools/release.mjs
 *   node tools/release.mjs --skip-build
 *
 * 会读取 package.json 的 version，构建安装包，创建并推送 v<version> 标签；
 * 如果设置了 GH_TOKEN / GITHUB_TOKEN，还会创建 GitHub Release 并上传安装包和校验文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'Floatingice233/TingMuni';
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '1.0.0';
const TAG = `v${VERSION}`;
const INSTALLER = path.join(ROOT, 'dist', `TingMuni-Setup-${VERSION}.exe`);
const CHECKSUM = `${INSTALLER}.sha256`;
const NOTES_FILE = path.join(ROOT, 'RELEASE_NOTES.md');
const SKIP_BUILD = process.argv.includes('--skip-build');
const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';

function run(cmd, args) {
  const result = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function git(args) {
  return spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', windowsHide: true });
}

async function api(method, url, body, extraHeaders = {}) {
  const headers = {
    authorization: `Bearer ${TOKEN}`,
    accept: 'application/vnd.github+json',
    'user-agent': `TingMuni-Release/${VERSION}`,
    ...extraHeaders,
  };
  const init = { method, headers };
  if (body !== undefined) {
    if (Buffer.isBuffer(body)) {
      init.body = body;
      headers['content-type'] = headers['content-type'] || 'application/octet-stream';
      headers['content-length'] = String(body.length);
    } else {
      init.body = JSON.stringify(body);
      headers['content-type'] = 'application/json';
    }
  }
  const res = await fetch(url, init);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const detail = data?.message || text || `HTTP ${res.status}`;
    throw new Error(`${method} ${url} 失败：${detail}`);
  }
  return data;
}

const status = git(['status', '--porcelain']);
if (status.stdout.trim()) {
  console.error('工作区不干净，请先提交或清理后再发布。');
  console.error(status.stdout.trim());
  process.exit(1);
}

if (!SKIP_BUILD) {
  run(process.execPath, [path.join(ROOT, 'tools', 'build-installer.mjs')]);
}
if (!fs.existsSync(INSTALLER)) {
  console.error(`找不到安装包：${INSTALLER}`);
  process.exit(1);
}

const RELEASE_DIR = path.join(ROOT, 'release');
fs.mkdirSync(RELEASE_DIR, { recursive: true });
for (const file of [INSTALLER, CHECKSUM, NOTES_FILE, path.join(ROOT, 'README.md')]) {
  if (fs.existsSync(file)) {
    fs.copyFileSync(file, path.join(RELEASE_DIR, path.basename(file)));
  }
}
console.log(`本地发布副本已更新：${RELEASE_DIR}`);

const tagExists = git(['rev-parse', '-q', '--verify', `refs/tags/${TAG}`]).status === 0;
if (!tagExists) {
  run('git', ['tag', TAG]);
  run('git', ['push', 'origin', TAG]);
  console.log(`已推送标签 ${TAG}`);
} else {
  console.log(`标签 ${TAG} 已存在`);
}

if (!TOKEN) {
  console.log('未设置 GH_TOKEN / GITHUB_TOKEN，跳过 GitHub Release 创建。');
  console.log(`请手动创建 Release ${TAG}，上传：${INSTALLER} 和 ${CHECKSUM}`);
  process.exit(0);
}

const notes = fs.existsSync(NOTES_FILE)
  ? fs.readFileSync(NOTES_FILE, 'utf8')
  : `TingMuni ${VERSION}`;
let release;
try {
  release = await api('GET', `https://api.github.com/repos/${REPO}/releases/tags/${TAG}`);
  release = await api('PATCH', `https://api.github.com/repos/${REPO}/releases/${release.id}`, {
    name: `TingMuni ${TAG}`,
    body: notes,
    draft: false,
    prerelease: false,
  });
} catch (e) {
  if (!/404|Not Found/i.test(e.message)) throw e;
  release = await api('POST', `https://api.github.com/repos/${REPO}/releases`, {
    tag_name: TAG,
    name: `TingMuni ${TAG}`,
    body: notes,
    draft: false,
    prerelease: false,
  });
}

for (const file of [INSTALLER, CHECKSUM]) {
  const name = path.basename(file);
  const existing = (release.assets || []).find((a) => a.name === name);
  if (existing) {
    await api('DELETE', `https://api.github.com/repos/${REPO}/releases/assets/${existing.id}`);
  }
  const buf = fs.readFileSync(file);
  const uploaded = await api(
    'POST',
    `https://uploads.github.com/repos/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
    buf,
    { 'content-type': 'application/octet-stream' },
  );
  console.log(`已上传：${uploaded.name}（${(buf.length / 1048576).toFixed(1)} MB）`);
}

console.log(`✅ 发布完成：${release.html_url}`);
