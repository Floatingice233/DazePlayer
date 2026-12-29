export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function request(url, opts = {}) {
  const { method = 'GET', headers = {}, body, timeout = 20000, redirect = 'follow' } = opts;
  const init = {
    method,
    headers: { 'user-agent': UA, ...headers },
    redirect,
    signal: AbortSignal.timeout(timeout),
  };
  if (body !== undefined) init.body = body;
  return fetch(url, init);
}

export async function fetchJson(url, opts = {}) {
  const r = await request(url, opts);
  const text = await r.text();
  if (!r.ok) {
    throw new Error(`HTTP ${r.status} ${url.slice(0, 120)} :: ${text.slice(0, 200)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`返回内容不是 JSON：${text.slice(0, 200)}`);
  }
}

export async function postJson(url, payload, opts = {}) {
  return fetchJson(url, {
    ...opts,
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
    body: JSON.stringify(payload),
  });
}

export function withQuery(base, params) {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
  }
  return u.toString();
}
