import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBrowserMock, createFetch, jsonResponse, loadBackground, tick,
} from './helpers.mjs';

const PAGE_URL = 'https://x.com/user/status/1700000000000000000';
const JOB_ID = 'a'.repeat(16);
const RAW_INFO = {
  type: 'video', title: 'Real public post', duration: 12,
  video: [{ id: '720', label: '720p', res: 720 }], audio: [],
};
const START = {
  type: 'MEDIAGRAB_START', url: PAGE_URL, info: RAW_INFO,
  selection: { kind: 'video', quality: '720' },
};

function backend({ status = 'queued', info = RAW_INFO, infoStatus = 200, failPoll = false } = {}) {
  const currentStatus = () => typeof status === 'function' ? status() : status;
  return createFetch(async (url, init = {}) => {
    if (url.endsWith('/api/info')) return jsonResponse(info, infoStatus);
    if (url.endsWith('/api/download')) return jsonResponse({ id: JOB_ID, status: 'queued', title: 'Real public post', label: '720p' });
    if (url.endsWith(`/api/jobs/${JOB_ID}/cancel`)) return jsonResponse({ id: JOB_ID, status: 'cancelled' });
    if (url.endsWith(`/api/jobs/${JOB_ID}`)) {
      if (failPoll) throw new TypeError('network down');
      const state = currentStatus();
      if (state === 'missing') return jsonResponse({ error: 'Job not found or expired', code: 'not_found' }, 404);
      return jsonResponse({
        id: JOB_ID, status: state, title: 'Real public post', filename: '../../Real public post (720p).mp4',
        progress: state === 'downloading' ? 37 : state === 'finished' ? 100 : 0,
        error: state === 'error' ? 'This content requires login.' : '',
        error_code: state === 'error' ? 'login_required' : '',
        finished: state === 'finished' ? 1700000000 : null,
        expires: state === 'finished' ? 1700001800 : null,
      });
    }
    throw new Error(`Unexpected endpoint: ${url}`);
  });
}

async function started(_env, status = 'queued') {
  const mock = createBrowserMock();
  const fetch = backend({ status });
  const context = await loadBackground(mock.browser, { fetch });
  const response = await context.MediaGrabBackground.handleMessage(START);
  assert.equal(response.ok, true, response.error?.message);
  return { mock, fetch, context, job: response.job };
}

test('runs the real inspect → start → poll → Firefox download workflow', async () => {
  let status = 'queued';
  const { mock, fetch, context, job } = await started(undefined, () => status);
  assert.equal(job.id, JOB_ID);
  assert.equal(mock.alarms.has('mediagrab.poll'), true);
  assert.equal(mock.badge.text, '1');

  const inspected = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_INSPECT', url: PAGE_URL });
  assert.equal(inspected.ok, true);
  assert.equal(inspected.rawInfo, RAW_INFO);
  assert.equal(inspected.info.options[0].quality, '720');

  status = 'finished';
  const finished = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_GET_STATE' });
  assert.equal(finished.ok, true);
  assert.equal(mock.downloads.length, 1);
  const download = mock.downloads[0];
  assert.equal(download.url, `https://mediagrab-ws9w.onrender.com/api/jobs/${JOB_ID}/file`);
  assert.equal(download.filename, 'Real public post (720p).mp4');
  assert.equal(download.conflictAction, 'uniquify');
  assert.equal(download.saveAs, false);

  await mock.browser.downloads.onChanged.listeners[0]({ state: 'complete' }, download.id);
  await tick();
  await tick();
  const state = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_GET_STATE' });
  assert.equal(state.jobs[0].status, 'complete');
  assert.equal(state.jobs[0].downloadStatus, 'complete');
  assert.equal(mock.badge.text, '');
  assert.ok(fetch.calls.some((call) => call.url.endsWith('/api/info')));
  assert.ok(fetch.calls.some((call) => call.url.endsWith('/api/download')));
});

test('bot protection returns a human-check handoff, never a fake result', async () => {
  const mock = createBrowserMock();
  const fetch = createFetch(async () => jsonResponse({ error: 'Please complete the quick human check and try again.', code: 'bot_check_required' }, 403));
  const context = await loadBackground(mock.browser, { fetch });
  const response = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_INSPECT', url: PAGE_URL });
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'human_check_required');
  assert.match(response.error.message, /does not bypass/);
  assert.equal(mock.downloads.length, 0);
});

test('inaccessible content is passed through as an error', async () => {
  const mock = createBrowserMock();
  const fetch = backend({ infoStatus: 400, info: { error: 'This content requires login.', code: 'login_required' } });
  const context = await loadBackground(mock.browser, { fetch });
  const response = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_INSPECT', url: PAGE_URL });
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'login_required');
});

test('refuses to start a job when MediaGrab found no formats', async () => {
  const mock = createBrowserMock();
  const fetch = backend();
  const context = await loadBackground(mock.browser, { fetch });
  const response = await context.MediaGrabBackground.handleMessage({
    ...START, info: { type: 'video', title: 'Empty', video: [], audio: [] },
  });
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'no_media');
  assert.equal(fetch.calls.length, 0);
  assert.equal(mock.downloads.length, 0);
});

test('rejects a format that was not returned by MediaGrab', async () => {
  const mock = createBrowserMock();
  const fetch = backend();
  const context = await loadBackground(mock.browser, { fetch });
  const response = await context.MediaGrabBackground.handleMessage({
    ...START, selection: { kind: 'video', quality: '4320' },
  });
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'invalid_selection');
  assert.equal(fetch.calls.length, 0);
});

test('cancels an active server job through the real endpoint', async () => {
  const { mock, context } = await started(undefined, 'downloading');
  const response = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_CANCEL', id: JOB_ID });
  assert.equal(response.ok, true);
  assert.equal(response.job.status, 'cancelled');
  assert.equal(mock.alarms.has('mediagrab.poll'), false);
  assert.equal(mock.downloads.length, 0);
});

test('server-side job failures are shown and never start a browser download', async () => {
  const { mock, context } = await started(undefined, 'error');
  await context.MediaGrabBackground.pollJobs();
  const jobs = await context.MediaGrabBackground.readJobs();
  assert.equal(jobs[0].status, 'error');
  assert.equal(jobs[0].errorCode, 'login_required');
  assert.equal(mock.downloads.length, 0);
  assert.equal(mock.alarms.has('mediagrab.poll'), false);
});

test('temporary polling failures keep the job active and report lost contact', async () => {
  const { mock, context } = await started(undefined, 'queued');
  mock.browser.runtime.getBrowserInfo = async () => ({ name: 'Firefox', version: '140.0' });
  const failing = backend({ failPoll: true });
  const reloaded = await loadBackground(mock.browser, { fetch: failing });
  // The original context owns the in-memory fetch; exercise a fresh event page instead.
  const first = await reloaded.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_GET_STATE' });
  assert.equal(first.ok, true);
  const jobs = await reloaded.MediaGrabBackground.readJobs();
  assert.equal(jobs[0].status, 'queued');
  assert.match(jobs[0].connectionError, /retrying automatically/);
  assert.equal(mock.alarms.has('mediagrab.poll'), true);
  assert.ok(context.MediaGrabBackground);
});

test('expired jobs become clear errors', async () => {
  const { mock, context } = await started(undefined, 'missing');
  await context.MediaGrabBackground.pollJobs();
  const jobs = await context.MediaGrabBackground.readJobs();
  assert.equal(jobs[0].status, 'error');
  assert.equal(jobs[0].errorCode, 'expired');
  assert.equal(mock.downloads.length, 0);
});

test('an event page restart resumes a finished job and starts the Firefox download', async () => {
  const { mock, context } = await started(undefined, 'queued');
  assert.ok(context.MediaGrabBackground);
  const restarted = await loadBackground(mock.browser, { fetch: backend({ status: 'finished' }) });
  await restarted.MediaGrabBackground.resume();
  assert.equal(mock.downloads.length, 1);
  const jobs = await restarted.MediaGrabBackground.readJobs();
  assert.equal(jobs[0].status, 'downloading_file');
});

test('Download again creates a new Firefox download instead of re-adopting the old one', async () => {
  let status = 'queued';
  const { mock, context } = await started(undefined, () => status);
  status = 'finished';
  await context.MediaGrabBackground.pollJobs();
  assert.equal(mock.downloads.length, 1);
  await mock.browser.downloads.onChanged.listeners[0]({ state: 'complete' }, mock.downloads[0].id);
  await tick();
  await tick();
  const response = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_REDOWNLOAD', id: JOB_ID });
  assert.equal(response.ok, true);
  assert.equal(mock.downloads.length, 2);
});

test('Firefox download failures retry a bounded number of times', async () => {
  const mock = createBrowserMock();
  mock.browser.downloads.download = async () => { throw new Error('Disk full'); };
  const context = await loadBackground(mock.browser, { fetch: backend({ status: 'finished' }) });
  const startedResponse = await context.MediaGrabBackground.handleMessage(START);
  assert.equal(startedResponse.ok, true);
  await context.MediaGrabBackground.pollJobs();
  let jobs = await context.MediaGrabBackground.readJobs();
  assert.equal(jobs[0].status, 'download_retry');
  assert.equal(jobs[0].downloadAttempts, 1);
  await context.MediaGrabBackground.pollJobs();
  await context.MediaGrabBackground.pollJobs();
  jobs = await context.MediaGrabBackground.readJobs();
  assert.equal(jobs[0].status, 'download_failed');
  assert.equal(jobs[0].downloadAttempts, 3);
  assert.match(jobs[0].downloadError, /Disk full/);
});

test('Firefox version and missing APIs are checked before any API call', async () => {
  const mock = createBrowserMock({ version: '114.0' });
  const fetch = backend();
  const context = await loadBackground(mock.browser, { fetch });
  const state = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_GET_STATE' });
  assert.equal(state.compatibility.ok, false);
  const response = await context.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_INSPECT', url: PAGE_URL });
  assert.equal(response.error.code, 'incompatible_firefox');
  assert.equal(fetch.calls.length, 0);

  const modern = createBrowserMock({ version: '140.0' });
  delete modern.browser.downloads.download;
  const modernContext = await loadBackground(modern.browser, { fetch: backend() });
  const modernState = await modernContext.MediaGrabBackground.handleMessage({ type: 'MEDIAGRAB_GET_STATE' });
  assert.equal(modernState.compatibility.ok, false);
});

test('only one active extension job is allowed', async () => {
  const { context } = await started(undefined, 'queued');
  const response = await context.MediaGrabBackground.handleMessage(START);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'already_active');
  assert.equal(response.error.job.id, JOB_ID);
});
