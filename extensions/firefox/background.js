/* MediaGrab Firefox MV3 event page.
 * Owns API calls, job polling and Firefox downloads so the workflow survives the
 * popup closing. Firefox uses background.scripts (an event page), not the
 * Chromium-only background.service_worker key.
 */
(function (root) {
  'use strict';

  const browserApi = root.browser;
  if (!browserApi) return;
  const Core = root.MediaGrabCore;
  const Client = root.MediaGrabApi;
  const STORAGE_KEY = 'mediagrab.jobs.v1';
  const POLL_ALARM = 'mediagrab.poll';
  const MAX_JOBS = 10;
  const RETENTION_MS = 24 * 60 * 60 * 1000;
  const MAX_DOWNLOAD_ATTEMPTS = 3;

  let writeQueue = Promise.resolve();
  let polling = false;
  let resuming = false;
  let starting = false;

  function errorFor(error) {
    return {
      message: String(error?.message || 'Something went wrong. Please try again.'),
      code: String(error?.code || 'failed'),
      status: Number(error?.status) || 0,
      retryAfter: Number(error?.retryAfter) || 0,
    };
  }

  async function compatibility() {
    let info = null;
    try { info = await browserApi.runtime.getBrowserInfo(); } catch { /* reported below */ }
    const missing = [];
    if (!browserApi.runtime?.getBrowserInfo) missing.push('runtime.getBrowserInfo');
    if (!browserApi.storage?.local) missing.push('storage.local');
    if (!browserApi.alarms?.create) missing.push('alarms');
    if (!browserApi.downloads?.download || !browserApi.downloads?.search) missing.push('downloads');
    if (!browserApi.downloads?.onChanged) missing.push('downloads.onChanged');
    if (!browserApi.action?.setBadgeText) missing.push('action');
    return Core.checkFirefoxCompatibility(info, missing);
  }

  async function requireCompatible() {
    const result = await compatibility();
    if (!result.ok) throw new Client.MediaGrabError(result.message, 'incompatible_firefox');
    return result;
  }

  async function readJobs() {
    try {
      const bag = await browserApi.storage.local.get(STORAGE_KEY);
      const list = Array.isArray(bag?.[STORAGE_KEY]) ? bag[STORAGE_KEY] : [];
      return list.filter((job) => job && Core.validJobId(job.id) && typeof job.status === 'string').slice(0, MAX_JOBS);
    } catch { return []; }
  }

  async function writeJobs(jobs) {
    const now = Date.now();
    const kept = jobs
      .filter((job) => Core.isActiveRecord(job) || now - (Number(job.updatedAt) || Number(job.createdAt) || 0) <= RETENTION_MS)
      .sort((a, b) => Number(Core.isActiveRecord(b)) - Number(Core.isActiveRecord(a))
        || (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
      .slice(0, MAX_JOBS);
    await browserApi.storage.local.set({ [STORAGE_KEY]: kept });
    return kept;
  }

  function mutateJobs(change) {
    const run = writeQueue.catch(() => {}).then(async () => {
      const jobs = await readJobs();
      const result = await change(jobs);
      await writeJobs(jobs);
      return result;
    });
    writeQueue = run.catch(() => {});
    return run;
  }

  async function updateJob(id, patch) {
    return mutateJobs((jobs) => {
      const job = jobs.find((item) => item.id === id);
      if (!job) return null;
      Object.assign(job, patch, { updatedAt: Date.now() });
      return job;
    });
  }

  async function emit(job) {
    if (!job) return;
    try { await browserApi.runtime.sendMessage({ type: 'MEDIAGRAB_JOB_UPDATE', job }); } catch { /* popup closed */ }
  }

  async function refreshBadge() {
    const jobs = await readJobs();
    const count = jobs.filter(Core.isActiveRecord).length;
    try {
      await browserApi.action.setBadgeText({ text: count ? (count > 9 ? '9+' : String(count)) : '' });
      await browserApi.action.setBadgeBackgroundColor({ color: '#8b5cf6' });
      await browserApi.action.setTitle({ title: count ? `MediaGrab — ${count} active download${count === 1 ? '' : 's'}` : 'MediaGrab — check this public post' });
    } catch { /* badge cosmetics must never break a download */ }
  }

  async function scheduleAlarm() {
    const jobs = await readJobs();
    const needed = jobs.some((job) => Core.isServerActive(job) || job.status === 'download_retry');
    try {
      if (needed) await browserApi.alarms.create(POLL_ALARM, { periodInMinutes: 0.5 });
      else await browserApi.alarms.clear(POLL_ALARM);
    } catch { /* polling still runs when the popup asks for state */ }
  }

  function patchFromServer(job, data) {
    return {
      status: data.status,
      stage: Core.sanitizeFilename(data.stage, ''),
      progress: Number(data.progress) || 0,
      title: String(data.title || job.title).replace(/\s+/g, ' ').trim().slice(0, 200) || job.title,
      filename: Core.sanitizeFilename(data.filename || job.filename),
      error: String(data.error || '').slice(0, 500),
      errorCode: String(data.error_code || '').slice(0, 60),
      finishedAt: data.finished ? Number(data.finished) * 1000 : null,
      expires: data.expires ? Number(data.expires) * 1000 : null,
      connectionError: '',
      updatedAt: Date.now(),
    };
  }

  async function existingDownload(record) {
    const url = Core.jobFileUrl(record.id);
    let items = [];
    try { items = await browserApi.downloads.search({ url, limit: 20 }); } catch { return null; }
    const earliest = Date.parse(new Date((Number(record.fileReadyAt) || Date.now()) - 10000).toISOString());
    return items.find((item) => item.id !== record.downloadId
      && ['in_progress', 'complete'].includes(item.state)
      && Date.parse(item.startTime || '') >= earliest) || null;
  }

  async function startFileDownload(record, job, { deduplicate = true } = {}) {
    if (!Core.validJobId(record.id)) return null;
    if (job.status !== 'finished') {
      const updated = await updateJob(record.id, patchFromServer(record, job));
      await emit(updated);
      return updated;
    }
    if (record.status === 'downloading_file' && record.downloadId !== null) return record;
    if ((Number(record.downloadAttempts) || 0) >= MAX_DOWNLOAD_ATTEMPTS && record.status !== 'file_ready') {
      const failed = await updateJob(record.id, {
        status: 'download_failed',
        downloadError: 'Firefox could not start the download after several attempts. Use Download again or open MediaGrab.',
        downloadStatus: 'interrupted',
        updatedAt: Date.now(),
      });
      await emit(failed);
      return failed;
    }

    const fileReadyAt = Number(record.fileReadyAt) || Date.now();
    let current = await updateJob(record.id, {
      status: 'file_ready',
      stage: 'finished',
      progress: 100,
      filename: Core.sanitizeFilename(job.filename || record.filename),
      fileReadyAt,
      finishedAt: job.finished ? Number(job.finished) * 1000 : fileReadyAt,
      expires: job.expires ? Number(job.expires) * 1000 : null,
      connectionError: '',
      updatedAt: Date.now(),
    });

    const existing = deduplicate ? await existingDownload(current) : null;
    if (existing) {
      current = await updateJob(current.id, {
        status: existing.state === 'complete' ? 'complete' : 'downloading_file',
        downloadId: existing.id,
        downloadStatus: existing.state,
        downloadError: '',
        updatedAt: Date.now(),
      });
      await emit(current);
      return current;
    }

    let downloadId;
    try {
      downloadId = await browserApi.downloads.download({
        url: Core.jobFileUrl(current.id),
        filename: current.filename,
        saveAs: false,
        conflictAction: 'uniquify',
      });
      if (typeof downloadId !== 'number' && typeof downloadId !== 'string') throw new Error('Firefox did not return a download ID.');
    } catch (error) {
      const attempts = (Number(current.downloadAttempts) || 0) + 1;
      const retry = attempts < MAX_DOWNLOAD_ATTEMPTS;
      current = await updateJob(current.id, {
        status: retry ? 'download_retry' : 'download_failed',
        downloadAttempts: attempts,
        downloadStatus: 'interrupted',
        downloadError: `Firefox could not start the file download: ${String(error?.message || error).slice(0, 240)}`,
        updatedAt: Date.now(),
      });
      await emit(current);
      await scheduleAlarm();
      return current;
    }

    current = await updateJob(current.id, {
      status: 'downloading_file',
      downloadId,
      downloadStatus: 'in_progress',
      downloadAttempts: (Number(current.downloadAttempts) || 0) + 1,
      downloadError: '',
      updatedAt: Date.now(),
    });
    await emit(current);
    await refreshBadge();
    return current;
  }

  async function reconcileDownloads() {
    const jobs = await readJobs();
    for (const record of jobs) {
      if (record.downloadId === null || record.downloadId === undefined || !['downloading_file', 'complete', 'download_failed'].includes(record.status)) continue;
      let item;
      try {
        const found = await browserApi.downloads.search({ id: record.downloadId });
        item = found?.[0];
      } catch { continue; }
      if (!item) continue;
      if (item.state === 'complete') {
        const updated = await updateJob(record.id, { status: 'complete', downloadStatus: 'complete', downloadError: '', updatedAt: Date.now() });
        await emit(updated);
      } else if (item.state === 'interrupted') {
        const reason = item.error || 'Firefox interrupted the download.';
        const updated = await updateJob(record.id, { status: 'download_failed', downloadStatus: 'interrupted', downloadError: String(reason).slice(0, 300), updatedAt: Date.now() });
        await emit(updated);
      }
    }
  }

  function isExpired(error) {
    return error?.status === 404 || error?.status === 410 || ['not_found', 'expired'].includes(error?.code);
  }

  async function pollJobs() {
    if (polling) return;
    polling = true;
    try {
      const jobs = await readJobs();
      for (const record of jobs) {
        if (Core.isServerActive(record)) {
          try {
            const data = await Client.getJob(record.id);
            if (Core.isServerActive({ status: data.status })) {
              const updated = await updateJob(record.id, patchFromServer(record, data));
              await emit(updated);
            } else if (data.status === 'finished') {
              await startFileDownload(record, data);
            } else {
              const updated = await updateJob(record.id, patchFromServer(record, data));
              await emit(updated);
            }
          } catch (error) {
            if (isExpired(error)) {
              const updated = await updateJob(record.id, {
                status: 'error', error: 'This MediaGrab job has expired. Check the page and start a new download.',
                errorCode: 'expired', updatedAt: Date.now(),
              });
              await emit(updated);
            } else {
              const updated = await updateJob(record.id, {
                connectionError: `Lost contact with MediaGrab; retrying automatically. ${String(error.message).slice(0, 180)}`,
                updatedAt: Date.now(),
              });
              await emit(updated);
            }
          }
        } else if (record.status === 'file_ready' || record.status === 'download_retry') {
          try {
            const data = await Client.getJob(record.id);
            await startFileDownload(record, data);
          } catch (error) {
            if (isExpired(error)) {
              const updated = await updateJob(record.id, {
                status: 'error', error: 'The MediaGrab file expired before Firefox could save it. Check the page and try again.',
                errorCode: 'expired', updatedAt: Date.now(),
              });
              await emit(updated);
            } else {
              await updateJob(record.id, {
                connectionError: `Waiting to reach MediaGrab again. ${String(error.message).slice(0, 180)}`,
                updatedAt: Date.now(),
              });
            }
          }
        }
      }
      await reconcileDownloads();
    } finally {
      polling = false;
      await refreshBadge();
      await scheduleAlarm();
    }
  }

  async function resume() {
    if (resuming) return;
    resuming = true;
    try {
      const support = await compatibility();
      if (!support.ok) return;
      await reconcileDownloads();
      const jobs = await readJobs();
      for (const record of jobs) {
        if (record.status !== 'file_ready' && record.status !== 'download_retry') continue;
        try {
          const data = await Client.getJob(record.id);
          await startFileDownload(record, data);
        } catch (error) {
          if (isExpired(error)) {
            await updateJob(record.id, { status: 'error', error: 'The MediaGrab file has expired. Check the page and try again.', errorCode: 'expired', updatedAt: Date.now() });
          }
        }
      }
      await pollJobs();
    } finally {
      resuming = false;
      await refreshBadge();
      await scheduleAlarm();
    }
  }

  async function inspect(message) {
    const detected = Core.detectMediaPage(message.url);
    if (!detected.supported) throw new Client.MediaGrabError(detected.message, detected.code);
    const { raw, info } = await Client.getInfoDetails(detected.url);
    return { ok: true, detected, info, rawInfo: raw };
  }

  async function start(message) {
    if (starting) {
      const active = (await readJobs()).find(Core.isActiveRecord);
      throw new Client.MediaGrabError('A MediaGrab download is already being prepared. Wait for it or cancel it first.', 'already_active', 0, { job: active || null });
    }
    starting = true;
    try {
      const active = (await readJobs()).find(Core.isActiveRecord);
      if (active) throw new Client.MediaGrabError('A MediaGrab download is already active. Wait for it or cancel it first.', 'already_active', 0, { job: active });
      const detected = Core.detectMediaPage(message.url);
      if (!detected.supported) throw new Client.MediaGrabError(detected.message, detected.code);
      const info = Core.normalizeInfo(message.info, detected.url);
      const body = Core.buildDownloadRequest(info, message.selection, detected.url);
      const data = await Client.startDownload(body);
      const record = Core.createJobRecord(data, body, info);
      await mutateJobs((jobs) => { jobs.unshift(record); });
      await refreshBadge();
      await scheduleAlarm();
      await emit(record);
      if (record.status === 'finished') await startFileDownload(record, data);
      return { ok: true, job: record };
    } finally { starting = false; }
  }

  async function cancel(message) {
    if (!Core.validJobId(message.id)) throw new Client.MediaGrabError('Invalid MediaGrab job ID.', 'invalid_job');
    const record = (await readJobs()).find((job) => job.id === message.id);
    if (!record) throw new Client.MediaGrabError('That download is no longer tracked.', 'not_found', 404);
    if (!Core.isServerActive(record)) throw new Client.MediaGrabError('Only a job that MediaGrab is still preparing can be cancelled here.', 'not_cancellable', 409);
    const data = await Client.cancelJob(record.id);
    const updated = await updateJob(record.id, patchFromServer(record, data));
    await emit(updated);
    await refreshBadge();
    await scheduleAlarm();
    return { ok: true, job: updated };
  }

  async function redownload(message) {
    if (!Core.validJobId(message.id)) throw new Client.MediaGrabError('Invalid MediaGrab job ID.', 'invalid_job');
    const record = (await readJobs()).find((job) => job.id === message.id);
    if (!record) throw new Client.MediaGrabError('That download is no longer tracked.', 'not_found', 404);
    if (Core.isActiveRecord(record)) throw new Client.MediaGrabError('This download is still active.', 'already_active', 409);
    const data = await Client.getJob(record.id);
    if (data.status !== 'finished') {
      const updated = await updateJob(record.id, patchFromServer(record, data));
      await emit(updated);
      return { ok: true, job: updated };
    }
    const updated = await startFileDownload(
      { ...record, status: 'file_ready', fileReadyAt: Date.now(), downloadId: null, downloadAttempts: 0, downloadError: '' },
      data,
      { deduplicate: false },
    );
    await refreshBadge();
    await scheduleAlarm();
    return { ok: true, job: updated };
  }

  async function handleMessage(message) {
    if (!message || typeof message.type !== 'string') return { ok: false, error: errorFor(new Client.MediaGrabError('Invalid message.', 'invalid_request')) };
    try {
      if (message.type === 'MEDIAGRAB_GET_STATE') {
        await resume();
        const jobs = (await readJobs()).sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        return { ok: true, jobs, compatibility: await compatibility() };
      }
      await requireCompatible();
      if (message.type === 'MEDIAGRAB_INSPECT') return await inspect(message);
      if (message.type === 'MEDIAGRAB_START') return await start(message);
      if (message.type === 'MEDIAGRAB_CANCEL') return await cancel(message);
      if (message.type === 'MEDIAGRAB_REDOWNLOAD') return await redownload(message);
      return { ok: false, error: errorFor(new Client.MediaGrabError('Unknown MediaGrab request.', 'invalid_request')) };
    } catch (error) {
      return { ok: false, error: { ...errorFor(error), job: error?.job || null } };
    }
  }

  browserApi.runtime.onMessage.addListener((message, sender) => {
    if (sender?.id && sender.id !== browserApi.runtime.id) return undefined;
    if (sender?.url && !sender.url.startsWith(browserApi.runtime.getURL(''))) return undefined;
    return handleMessage(message);
  });
  browserApi.runtime.onStartup.addListener(() => { void resume(); });
  browserApi.runtime.onInstalled.addListener(() => { void resume(); });
  browserApi.alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === POLL_ALARM) void pollJobs();
  });
  browserApi.downloads.onChanged.addListener((delta, id) => {
    if (!delta?.state) return;
    void mutateJobs((jobs) => {
      const job = jobs.find((item) => item.downloadId === id);
      if (!job) return null;
      if (delta.state === 'complete') Object.assign(job, { status: 'complete', downloadStatus: 'complete', downloadError: '' });
      else if (delta.state === 'interrupted') Object.assign(job, {
        status: 'download_failed', downloadStatus: 'interrupted',
        downloadError: String(delta.error?.current || 'Firefox interrupted the download.').slice(0, 300),
      });
      else Object.assign(job, { downloadStatus: delta.state });
      job.updatedAt = Date.now();
      return job;
    }).then(async (job) => {
      await emit(job);
      await refreshBadge();
      await scheduleAlarm();
    }).catch(() => {});
  });

  root.MediaGrabBackground = Object.freeze({ handleMessage, resume, pollJobs, readJobs });
})(globalThis);
