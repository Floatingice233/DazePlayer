import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { USER_DIR, CACHE_DIR, ROOT, loadConfig } from './config.mjs';
import { resolveBinaries } from './ffmpeg.mjs';
import { getStreamSpec } from './media.mjs';
import { updateJob } from './jobs.mjs';

// 先用默认源（最稳），失败再试国内镜像
const PIP_MIRRORS = ['', 'https://pypi.tuna.tsinghua.edu.cn/simple', 'https://mirrors.aliyun.com/pypi/simple/'];
const PY_CANDIDATES = [
  process.env.XJ_PYTHON,
  'python',
  'python3',
  'C:\\Users\\Floating_ice\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe',
].filter(Boolean);

/** venv 位置：优先用户数据目录，开发时也认 tools/asr-venv */
export function venvDir() {
  if (process.env.XJ_ASR_VENV) return path.resolve(process.env.XJ_ASR_VENV);
  const candidates = [path.join(USER_DIR, 'asr-venv'), path.join(USER_DIR, 'tools', 'asr-venv')];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'Scripts', 'python.exe')) || fs.existsSync(path.join(dir, 'bin', 'python'))) {
      return dir;
    }
  }
  return candidates[0];
}

export function venvPython() {
  const dir = venvDir();
  const win = path.join(dir, 'Scripts', 'python.exe');
  if (fs.existsSync(win)) return win;
  const nix = path.join(dir, 'bin', 'python');
  return fs.existsSync(nix) ? nix : '';
}

export function asrStatus() {
  const py = venvPython();
  // python.exe 在 <venv>/Scripts/ 下，包在 <venv>/Lib/site-packages/
  const venvRoot = py ? path.dirname(path.dirname(py)) : '';
  const pkgDir = venvRoot ? path.join(venvRoot, 'Lib', 'site-packages', 'faster_whisper') : '';
  const installed = Boolean(pkgDir) && fs.existsSync(pkgDir);
  return {
    ready: installed,
    venvExists: Boolean(py),
    venv: venvDir(),
    model: loadConfig().asrModel || 'base',
    engine: 'faster-whisper',
  };
}

/* ---------------- 子进程：统一用文件重定向（避免管道受限） ---------------- */

function tmpFile(ext) {
  const dir = path.join(CACHE_DIR, 'tmp');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.${ext}`);
}

function canRun(bin, args = ['-V']) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { stdio: 'ignore', windowsHide: true });
    } catch {
      resolve(false);
      return;
    }
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

async function findPython() {
  for (const bin of PY_CANDIDATES) {
    if (await canRun(bin)) return bin;
  }
  throw new Error('没找到 python，本地识别需要机器上装了 Python 3.9+');
}

function runToFile(bin, args, { timeout = 30 * 60 * 1000 } = {}) {
  const errFile = tmpFile('log');
  const outFile = tmpFile('out');
  const errFd = fs.openSync(errFile, 'w');
  const outFd = fs.openSync(outFile, 'w');
  const child = spawn(bin, args, {
    stdio: ['ignore', outFd, errFd],
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', HF_ENDPOINT: process.env.HF_ENDPOINT || 'https://hf-mirror.com' },
  });

  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      reject(new Error(`命令超时：${path.basename(bin)}`));
    }, timeout);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        fs.closeSync(errFd);
        fs.closeSync(outFd);
      } catch {}
      const err = fs.readFileSync(errFile, 'utf8').slice(-4000);
      const out = fs.readFileSync(outFile, 'utf8');
      fs.rmSync(errFile, { force: true });
      fs.rmSync(outFile, { force: true });
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${path.basename(bin)} 退出码 ${code}：${(err || out).trim().split('\n').slice(-3).join(' | ')}`));
    });
  });
  return { done, errFile };
}

/* ---------------- 环境准备 ---------------- */

async function ensureVenv(job) {
  let py = venvPython();
  if (!py) {
    const base = await findPython();
    const dir = venvDir();
    updateJob(job.id, { progress: 3, message: '创建 Python 环境（一次性）…' });
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    await runToFile(base, ['-m', 'venv', dir], { timeout: 5 * 60 * 1000 }).done;
    py = venvPython();
    if (!py) throw new Error('创建虚拟环境失败（python -m venv 没产出 python.exe）');
  }

  // 环境可能建好了但依赖没装完（比如上次网断了），这里补一次
  if (await canRun(py, ['-c', 'import faster_whisper'])) {
    updateJob(job.id, { progress: 42, message: '依赖已就绪' });
    return py;
  }

  updateJob(job.id, { progress: 8, message: '安装 faster-whisper（首次约 200MB，几分钟）…' });
  // 有离线 wheel 就直接本地装（快且不怕网络），没有才走 PyPI
  const wheelDirs = [
    path.join(USER_DIR, 'asr-wheels'),
    path.join(ROOT, 'tools', 'asr-wheels'),
  ].filter((d) => fs.existsSync(d) && fs.readdirSync(d).some((f) => f.endsWith('.whl')));

  if (wheelDirs.length) {
    updateJob(job.id, { progress: 10, message: '用本地 wheel 离线安装依赖…' });
    try {
      await runToFile(py, [
        '-m', 'pip', 'install',
        '--disable-pip-version-check',
        '--no-index',
        '--find-links', wheelDirs[0],
        '-q',
        'faster-whisper',
      ], { timeout: 15 * 60 * 1000 }).done;
      updateJob(job.id, { progress: 45, message: '依赖装好了（离线包）' });
      return py;
    } catch {
      /* 离线装失败，退回到联网安装 */
    }
  }

  let lastErr = null;
  for (const mirror of PIP_MIRRORS) {
    const args = [
      '-m', 'pip', 'install',
      '--disable-pip-version-check',
      '--timeout', '60',
      '--retries', '3',
      '-q',
      'faster-whisper',
    ];
    if (mirror) args.push('-i', mirror);
    try {
      await runToFile(py, args, { timeout: 20 * 60 * 1000 }).done;
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) throw new Error(`安装 faster-whisper 失败：${lastErr.message}`);
  updateJob(job.id, { progress: 45, message: '依赖装好了' });
  return py;
}

/* ---------------- 识别 ---------------- */

function extractWav(input, headers, start, end, outPath) {
  return (async () => {
    const { ffmpeg } = await resolveBinaries();
    const args = ['-nostdin', '-y', '-v', 'error'];
    const headerArgs = [];
    if (headers && Object.keys(headers).length) {
      headerArgs.push('-headers', `${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n`);
    }
    args.push('-ss', String(start), ...headerArgs, '-i', input, '-t', String(Math.max(0.5, end - start)));
    args.push('-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outPath);
    await runToFile(ffmpeg, args, { timeout: 10 * 60 * 1000 }).done;
    return outPath;
  })();
}

/**
 * 对曲目片段跑一次本地识别，结果写进 job。
 * @returns {Promise<Array<{t:number,text:string}>>}
 */
export async function transcribeTrack(track, job) {
  const cfg = loadConfig();
  const model = cfg.asrModel || 'base';
  const py = await ensureVenv(job);

  const wav = tmpFile('wav');
  const prefix = tmpFile('asr').replace(/\.asr$/, '');
  try {
    updateJob(job.id, { progress: 48, message: '提取片段音频…' });
    const spec = await getStreamSpec(track.source);
    await extractWav(spec.file || spec.url, spec.headers, track.start, track.end, wav);

    updateJob(job.id, { progress: 55, message: `加载模型 ${model} 并识别…（首次会下载模型）` });
    const script = path.join(ROOT, 'lib', 'asr.py');
    if (!fs.existsSync(script)) throw new Error(`缺少识别脚本：${script}`);
    const cache = path.join(USER_DIR, 'asr-cache');
    fs.mkdirSync(cache, { recursive: true });

    const runner = runToFile(py, [
      script,
      '--input', wav,
      '--out', prefix,
      '--model', model,
      '--lang', 'zh',
      '--cache', cache,
    ], { timeout: 60 * 60 * 1000 });

    const poll = setInterval(() => {
      try {
        const text = fs.readFileSync(runner.errFile, 'utf8');
        const hits = [...text.matchAll(/PROGRESS\s+(\d+)/g)];
        const pct = hits.length ? Number(hits[hits.length - 1][1]) : 0;
        if (pct > 0) {
          updateJob(job.id, {
            progress: Math.min(98, 55 + Math.round(pct * 0.43)),
            message: `识别中… ${pct}%`,
          });
        }
      } catch {}
    }, 800);

    try {
      await runner.done;
    } finally {
      clearInterval(poll);
    }

    const jsonPath = `${prefix}.json`;
    if (!fs.existsSync(jsonPath)) throw new Error('识别没有产出结果文件');
    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const lines = (data.lines || [])
      .map((l) => ({ t: Math.round(Number(l.start) * 100) / 100, text: String(l.text || '').trim() }))
      .filter((l) => l.text);
    if (!lines.length) throw new Error('这段音频里没识别出内容（可能没人声）');
    updateJob(job.id, { progress: 99, message: `识别完成，${lines.length} 行` });
    return lines;
  } finally {
    fs.rmSync(wav, { force: true });
    fs.rmSync(`${prefix}.json`, { force: true });
    fs.rmSync(`${prefix}.srt`, { force: true });
  }
}
