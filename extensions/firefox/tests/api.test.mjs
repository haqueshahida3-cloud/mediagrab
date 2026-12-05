import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApi, createFetch, jsonResponse } from './helpers.mjs';

const URL = 'https://x.com/user/status/1700000000000000000';
const INFO = {
  type: 'video', title: 'Real post', duration: 10,
  video: [{ id: '720', label: '720p', res: 720 }], audio: [],
};

test('uses the discovered /api/info endpoint and exact JSON contract', async () => {
  const fetch = createFetch(async () => jsonResponse(INFO));
  const { MediaGrabApi } = await loadApi({ fetch });
  const result = await MediaGrabApi.getInfoDetails(URL);
  assert.equal(fetch.calls.length, 1);
  const call = fetch.calls[0];
  assert.equal(call.url, 'https://mediagrab-ws9w.onrender.com/api/info');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.credentials, 'include');
  assert.equal(call.init.redirect, 'error');
  assert.equal(call.init.cache, 'no-store');
  assert.equal(call.init.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(call.init.body), { url: URL, playlist: false });
  assert.equal(result.raw, INFO);
  assert.equal(result.info.options[0].quality, '720');
});

test('starts jobs only through /api/download', async () => {
  const fetch = createFetch(async () => jsonResponse({ id: 'a'.repeat(16), status: 'queued' }));
  const { MediaGrabApi } = await loadApi({ fetch });
  const body = { url: URL, kind: 'video', quality: '720', label: '720p' };
  const job = await MediaGrabApi.startDownload(body);
  assert.equal(job.id, 'a'.repeat(16));
  assert.equal(fetch.calls[0].url, 'https://mediagrab-ws9w.onrender.com/api/download');
  assert.deepEqual(JSON.parse(fetch.calls[0].init.body), body);
});

test('polls and cancels the documented job endpoints', async () => {
  const id = 'b'.repeat(16);
  const fetch = createFetch(async (url, init) => {
    if (init.method === 'POST') return jsonResponse({ id, status: 'cancelled' });
    return jsonResponse({ id, status: 'downloading', progress: 42 });
  });
  const { MediaGrabApi } = await loadApi({ fetch });
  assert.equal((await MediaGrabApi.getJob(id)).progress, 42);
  assert.equal((await MediaGrabApi.cancelJob(id)).status, 'cancelled');
  assert.deepEqual(fetch.calls.map((call) => [call.url, call.init.method]), [
    [`https://mediagrab-ws9w.onrender.com/api/jobs/${id}`, 'GET'],
    [`https://mediagrab-ws9w.onrender.com/api/jobs/${id}/cancel`, 'POST'],
  ]);
});

test('refuses unsupported URLs before making a request', async () => {
  const fetch = createFetch(async () => { throw new Error('must not be called'); });
  const { MediaGrabApi } = await loadApi({ fetch });
  await assert.rejects(MediaGrabApi.getInfo('https://example.com/video'), (error) => error.code === 'unsupported_platform');
  assert.equal(fetch.calls.length, 0);
});

test('maps network failures without claiming extraction succeeded', async () => {
  const fetch = createFetch(async () => { throw new TypeError('Failed to fetch'); });
  const { MediaGrabApi } = await loadApi({ fetch, navigator: { onLine: false } });
  await assert.rejects(MediaGrabApi.getInfo(URL), (error) => error.code === 'network' && /offline/.test(error.message));
});

test('maps timeouts separately from network failures', async () => {
  let triggerTimeout;
  const fetch = createFetch((_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
    });
  }));
  const { MediaGrabApi } = await loadApi({
    fetch,
    setTimeout: (callback) => { triggerTimeout = callback; return 1; },
    clearTimeout: () => {},
  });
  const pending = MediaGrabApi.request('/api/health', { timeout: 5 });
  triggerTimeout();
  await assert.rejects(pending, (error) => error.code === 'timeout');
});

test('respects caller cancellation', async () => {
  const controller = new AbortController();
  const fetch = createFetch((_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
    });
  }));
  const { MediaGrabApi } = await loadApi({ fetch });
  const pending = MediaGrabApi.request('/api/health', { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (error) => error.code === 'aborted');
});

test('turns bot protection into an honest web-verification handoff', async () => {
  const fetch = createFetch(async () => jsonResponse({ error: 'Please complete the quick human check and try again.', code: 'bot_check_required' }, 403));
  const { MediaGrabApi } = await loadApi({ fetch });
  await assert.rejects(MediaGrabApi.getInfo(URL), (error) => error.code === 'human_check_required' && /does not bypass/.test(error.message));
});

test('preserves inaccessible-content errors and rate-limit retry hints', async () => {
  let status = 400;
  let body = { error: 'This content requires login.', code: 'login_required' };
  const fetch = createFetch(async () => jsonResponse(body, status, status === 429 ? { 'retry-after': '12' } : {}));
  const { MediaGrabApi } = await loadApi({ fetch });
  await assert.rejects(MediaGrabApi.getInfo(URL), (error) => error.code === 'login_required' && error.status === 400);
  status = 429;
  body = { error: 'Slow down.', code: 'rate_limited' };
  await assert.rejects(MediaGrabApi.getInfo(URL), (error) => error.code === 'rate_limited' && error.retryAfter === 12);
});

test('handles server errors and malformed success responses', async () => {
  let response = jsonResponse({ error: 'Processing failed.', code: 'ffmpeg_failed' }, 500);
  const fetch = createFetch(async () => response);
  const { MediaGrabApi } = await loadApi({ fetch });
  await assert.rejects(MediaGrabApi.getInfo(URL), (error) => error.code === 'ffmpeg_failed' && error.status === 500);
  response = jsonResponse(null, 200);
  await assert.rejects(MediaGrabApi.getInfo(URL), (error) => error.code === 'invalid_response');
});

test('rejects arbitrary hosts and malformed paths', async () => {
  const fetch = createFetch(async () => jsonResponse({}));
  const { MediaGrabApi } = await loadApi({ fetch });
  await assert.rejects(MediaGrabApi.request('//evil.example/api/info'), (error) => error.code === 'invalid_request');
  await assert.rejects(MediaGrabApi.request('https://evil.example/api/info'), (error) => error.code === 'invalid_request');
  assert.equal(fetch.calls.length, 0);
});

test('validates job IDs and response identity', async () => {
  const fetch = createFetch(async (_url, init) => jsonResponse(
    init.method === 'POST' ? { id: 'bad', status: 'queued' } : { id: 'c'.repeat(16), status: 'queued' },
  ));
  const { MediaGrabApi } = await loadApi({ fetch });
  await assert.rejects(MediaGrabApi.getJob('bad'), (error) => error.code === 'invalid_job');
  await assert.rejects(MediaGrabApi.getJob('d'.repeat(16)), (error) => error.code === 'invalid_response');
  await assert.rejects(MediaGrabApi.startDownload({ url: URL, kind: 'video', quality: '720' }), (error) => error.code === 'invalid_response');
  assert.equal(fetch.calls.length, 2);
});
