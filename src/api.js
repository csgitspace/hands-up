// Thin client for the Apps Script API. All transport details live here so the UI never knows
// whether it is talking to the hybrid backend, an all-Apps-Script build, or a future sync service.
//
// text/plain avoids a CORS preflight, which Apps Script cannot answer. Apps Script replies with a
// 302 to googleusercontent.com, which fetch follows.

import { API_URL, API_VERSION } from './config.js';

export class ApiError extends Error {
  constructor(code, message, response) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.response = response || null;
  }
}

let counter = 0;
export function newRequestId() {
  return `${Date.now().toString(36)}-${(++counter).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Call an API action. Resolves with the parsed response (always `ok: true`); rejects with ApiError.
 * @param {string} action
 * @param {object} [params]
 * @param {{url?: string, timeoutMs?: number}} [opts]
 */
export async function call(action, params = {}, { url = API_URL, timeoutMs = 20000 } = {}) {
  if (!url) throw new ApiError('NO_API_URL', 'The API URL is not configured.');
  const msg = { ...params, apiVersion: API_VERSION, requestId: newRequestId(), action };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(msg),
      signal: ctrl.signal,
    });
  } catch (err) {
    throw new ApiError(err.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK', err.name === 'AbortError' ? 'The server took too long to answer.' : 'Could not reach the server.');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError('BAD_RESPONSE', `Expected JSON from the server, got HTTP ${res.status}.`);
  }
  if (!data.ok) throw new ApiError(data.code || 'ERROR', data.message || 'The request failed.', data);
  return data;
}
