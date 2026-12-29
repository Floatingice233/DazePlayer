/** 极简内存任务表：耗时任务（装依赖、跑识别）用它回报进度 */
const jobs = new Map();
const TTL = 30 * 60 * 1000;

export function createJob(type) {
  const id = `job_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const job = {
    id,
    type,
    status: 'running',
    progress: 0,
    message: '准备中…',
    result: null,
    error: '',
    startedAt: Date.now(),
  };
  jobs.set(id, job);
  prune();
  return job;
}

export function getJob(id) {
  return jobs.get(id) || null;
}

export function updateJob(id, patch) {
  const job = jobs.get(id);
  if (!job) return null;
  Object.assign(job, patch);
  return job;
}

export function finishJob(id, { result, error }) {
  const job = jobs.get(id);
  if (!job) return null;
  job.status = error ? 'error' : 'done';
  job.progress = error ? job.progress : 100;
  job.result = result || null;
  job.error = error || '';
  job.updatedAt = Date.now();
  return job;
}

function prune() {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (now - job.startedAt > TTL) jobs.delete(id);
  }
}
