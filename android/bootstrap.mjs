import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [appDir, userDir, portFile, logFile, ffmpegPath, ffprobePath] = process.argv.slice(2);
const errorFile = portFile ? path.join(path.dirname(portFile), 'server.error') : '';

function writeError(error) {
  const text = error && error.stack ? error.stack : String(error);
  try {
    if (errorFile) {
      fs.mkdirSync(path.dirname(errorFile), { recursive: true });
      fs.writeFileSync(errorFile, text + '\n', 'utf8');
    }
  } catch {}
}

function appendLog(line) {
  if (!logFile) return;
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, line + '\n', 'utf8');
  } catch {}
}

function fail(error) {
  appendLog(`[bootstrap] ${error && error.stack ? error.stack : error}`);
  writeError(error);
  process.exit(1);
}

if (!appDir || !userDir || !portFile || !logFile) {
  fail(new Error('missing bootstrap arguments'));
}

try {
  fs.mkdirSync(userDir, { recursive: true });
  fs.mkdirSync(path.join(userDir, 'tmp'), { recursive: true });
  fs.rmSync(portFile, { force: true });
  fs.rmSync(errorFile, { force: true });

  process.env.XJ_USER_DIR = userDir;
  process.env.XJ_APP_VERSION = 'Android1.0.0a';
  process.env.XJ_HOST = '127.0.0.1';
  process.env.XJ_PORT = '0';
  process.env.HOME = userDir;
  process.env.TMPDIR = path.join(userDir, 'tmp');
  process.env.TMP = process.env.TMPDIR;
  process.env.TEMP = process.env.TMPDIR;
  if (ffmpegPath) process.env.XJ_FFMPEG = ffmpegPath;
  else delete process.env.XJ_FFMPEG;
  if (ffprobePath) process.env.XJ_FFPROBE = ffprobePath;
  else delete process.env.XJ_FFPROBE;
  process.chdir(appDir);

  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    const original = typeof console[level] === 'function' ? console[level].bind(console) : null;
    console[level] = (...parts) => {
      const text = parts
        .map((part) => {
          if (typeof part === 'string') return part;
          try {
            return JSON.stringify(part);
          } catch {
            return String(part);
          }
        })
        .join(' ');
      appendLog(`[${new Date().toISOString()}] [${level}] ${text}`);
      if (original) original(...parts);
    };
  }

  process.on('uncaughtException', (error) => {
    appendLog(`[uncaught] ${error && error.stack ? error.stack : error}`);
    writeError(error);
    process.exit(1);
  });
  process.on('unhandledRejection', (error) => {
    appendLog(`[unhandledRejection] ${error && error.stack ? error.stack : error}`);
  });

  const serverModule = await import(pathToFileURL(path.join(appDir, 'server.mjs')).href);
  const info = await serverModule.startServer({ port: 0, host: '127.0.0.1' });
  const tmpPort = portFile + '.tmp';
  fs.writeFileSync(tmpPort, String(info.port), 'utf8');
  fs.renameSync(tmpPort, portFile);
  console.log(`TINGMUNI_READY ${info.port}`);
} catch (error) {
  fail(error);
}
