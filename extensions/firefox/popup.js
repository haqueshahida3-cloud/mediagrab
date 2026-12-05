/* MediaGrab popup UI. All media decisions come from the background page and
 * the real MediaGrab API; this file never invents a format or a successful result.
 */
(function () {
  'use strict';

  const browserApi = globalThis.browser;
  const Core = globalThis.MediaGrabCore;
  const byId = (id) => document.getElementById(id);
  const els = {
    main: byId('main'),
    compatibility: byId('compatibilityPill'),
    pagePanel: byId('pagePanel'), pageHeading: byId('pageHeading'), pageMessage: byId('pageMessage'),
    pageUrl: byId('pageUrl'), platformMark: byId('platformMark'), inspectBtn: byId('inspectBtn'),
    resultPanel: byId('resultPanel'), resultPlatform: byId('resultPlatform'), resultTitle: byId('resultTitle'),
    resultMeta: byId('resultMeta'), resultNote: byId('resultNote'), resultWarning: byId('resultWarning'),
    thumbWrap: byId('thumbWrap'), resultThumb: byId('resultThumb'), blockedRow: byId('blockedRow'),
    blockedReason: byId('blockedReason'), blockedOpenBtn: byId('blockedOpenBtn'), formatRow: byId('formatRow'),
    formatSelect: byId('formatSelect'), formatHint: byId('formatHint'), downloadBtn: byId('downloadBtn'),
    jobPanel: byId('jobPanel'), jobIcon: byId('jobIcon'), jobTitle: byId('jobTitle'), jobStatus: byId('jobStatus'),
    progressWrap: byId('progressWrap'), progressBar: byId('progressBar'), progressFill: byId('progressFill'),
    progressText: byId('progressText'), jobError: byId('jobError'), jobCode: byId('jobCode'),
    cancelBtn: byId('cancelBtn'), retryDownloadBtn: byId('retryDownloadBtn'), backBtn: byId('backBtn'),
    noticePanel: byId('noticePanel'), noticeTitle: byId('noticeTitle'), noticeMessage: byId('noticeMessage'),
    noticeCode: byId('noticeCode'), noticePrimary: byId('noticePrimary'), noticeSecondary: byId('noticeSecondary'),
    loadingPanel: byId('loadingPanel'), loadingText: byId('loadingText'), openBtn: byId('openBtn'),
  };

  const state = {
    tabUrl: '', detected: null, rawInfo: null, info: null, job: null, jobs: [], busy: false, compatibility: null,
  };

  const MEDIA_LABELS = {
    video: 'Video', audio: 'Audio', photo: 'Photo', carousel: 'Carousel', album: 'Album',
    mixed: 'Mixed media', playlist: 'Playlist', gallery: 'Gallery',
  };
  const ERROR_TITLES = {
    unsupported_platform: 'Unsupported page',
    unsupported_page: 'Unsupported page',
    page_unavailable: 'Page address unavailable',
    invalid_url: 'Invalid page address',
    human_check_required: 'Human check required',
    incompatible_firefox: 'Firefox update required',
    private: 'Content isn’t accessible',
    login_required: 'Content isn’t accessible',
    age_restricted: 'Content isn’t accessible',
    unavailable: 'Content isn’t accessible',
    geo_blocked: 'Content isn’t accessible',
    forbidden: 'Content isn’t accessible',
    network: 'Connection problem',
    timeout: 'Connection problem',
    rate_limited: 'Too many requests',
    no_media: 'No downloadable media',
    invalid_response: 'Unexpected MediaGrab response',
    extension_unavailable: 'Extension unavailable',
    already_active: 'A download is already active',
  };

  function showOnly(name) {
    for (const key of ['pagePanel', 'resultPanel', 'jobPanel', 'noticePanel']) els[key].hidden = key !== name;
  }

  function setBusy(busy, message = '') {
    state.busy = busy;
    els.main.setAttribute('aria-busy', String(busy));
    els.loadingPanel.hidden = !busy;
    if (message) els.loadingText.textContent = message;
    els.inspectBtn.disabled = busy || !state.detected?.supported;
    els.downloadBtn.disabled = busy || !state.info?.canDownload;
    els.cancelBtn.disabled = busy;
    els.retryDownloadBtn.disabled = busy;
    els.backBtn.disabled = busy;
  }

  function renderCompatibility() {
    const result = state.compatibility;
    els.compatibility.textContent = result?.ok ? 'Firefox MV3' : 'Check Firefox';
    els.compatibility.classList.toggle('error', Boolean(result && !result.ok));
  }

  async function send(message) {
    try {
      return await browserApi.runtime.sendMessage(message);
    } catch (error) {
      return {
        ok: false,
        error: { message: 'The MediaGrab background page did not respond. Reload the extension and try again.', code: 'extension_unavailable' },
      };
    }
  }

  function renderPage() {
    showOnly('pagePanel');
    const detected = state.detected;
    els.platformMark.dataset.platform = detected?.platform || '';
    if (!state.tabUrl || !/^https?:\/\//i.test(state.tabUrl)) {
      els.platformMark.textContent = '–';
      els.pageHeading.textContent = 'Page address unavailable';
      els.pageMessage.textContent = 'Firefox does not expose a normal web address for this tab. Open a public post in a regular tab.';
      els.pageUrl.textContent = 'Internal, file, and browser-controlled pages cannot be sent.';
      els.inspectBtn.hidden = true;
      return;
    }
    els.pageUrl.textContent = detected?.url || state.tabUrl;
    els.pageUrl.title = detected?.url || state.tabUrl;
    els.inspectBtn.hidden = false;
    if (!detected?.supported) {
      els.platformMark.textContent = '!';
      els.pageHeading.textContent = detected?.platform ? `${Core.PLATFORM_META[detected.platform].label} page not supported` : 'Unsupported page';
      els.pageMessage.textContent = detected?.message || 'Open a public Facebook, Instagram, TikTok or X post.';
      els.inspectBtn.disabled = true;
      return;
    }
    els.platformMark.textContent = Core.PLATFORM_META[detected.platform].mark;
    els.pageHeading.textContent = `${Core.PLATFORM_META[detected.platform].label} link detected`;
    els.pageMessage.textContent = detected.message;
    els.inspectBtn.textContent = 'Check available media';
    els.inspectBtn.disabled = state.busy;
  }

  function renderResult() {
    showOnly('resultPanel');
    const info = state.info;
    const platform = Core.PLATFORM_META[info.platform];
    els.resultPlatform.textContent = `${platform.label} · ${MEDIA_LABELS[info.mediaType] || 'Public media'}`;
    els.resultTitle.textContent = info.title;
    const meta = [];
    if (info.type === 'gallery') meta.push(`${info.count} item${info.count === 1 ? '' : 's'}`);
    if (info.duration) meta.push(Core.formatDuration(info.duration));
    if (info.maxRes) meta.push(`Up to ${info.maxRes}p`);
    els.resultMeta.textContent = meta.join(' · ') || 'Public post';
    els.resultNote.hidden = !info.note;
    els.resultNote.textContent = info.note || '';
    els.resultWarning.hidden = !info.warning;
    els.resultWarning.textContent = info.warning || '';

    els.resultThumb.hidden = !info.thumbnail;
    els.thumbWrap.hidden = !info.thumbnail;
    if (info.thumbnail) {
      els.resultThumb.onerror = () => { els.resultThumb.hidden = true; };
      els.resultThumb.src = info.thumbnail;
    }

    els.blockedRow.hidden = info.canDownload;
    els.blockedReason.textContent = info.blockedReason || '';
    els.formatRow.hidden = !info.canDownload;
    els.downloadBtn.hidden = !info.canDownload;
    els.formatSelect.replaceChildren();
    if (info.type === 'gallery') {
      const option = document.createElement('option');
      option.value = '0';
      option.textContent = info.defaultSelection.label;
      els.formatSelect.append(option);
      els.formatSelect.disabled = true;
      els.formatHint.textContent = 'MediaGrab saves multiple items as one ZIP file.';
      els.downloadBtn.textContent = `Download all ${info.count} item${info.count === 1 ? '' : 's'}`;
    } else {
      els.formatSelect.disabled = false;
      info.options.forEach((item, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.textContent = `${item.kind === 'video' ? 'Video' : 'Audio'} · ${item.label}${item.detail ? ` · ${item.detail}` : ''}`;
        els.formatSelect.append(option);
      });
      const defaultIndex = Math.max(0, info.options.indexOf(info.defaultSelection));
      els.formatSelect.value = String(defaultIndex);
      els.formatHint.textContent = 'Only formats returned by MediaGrab are listed.';
      updateDownloadLabel();
    }
  }

  function currentSelection() {
    if (state.info?.type === 'gallery') return state.info.defaultSelection;
    const index = Number(els.formatSelect.value);
    return state.info?.options?.[index] || state.info?.defaultSelection || null;
  }

  function updateDownloadLabel() {
    const selection = currentSelection();
    els.downloadBtn.textContent = selection ? `Download ${selection.kind === 'video' ? 'video' : 'audio'}` : 'Download';
  }

  function jobStatusText(job) {
    const pct = Math.max(0, Math.min(100, Number(job.progress) || 0));
    switch (job.status) {
      case 'queued': return 'Queued on MediaGrab.';
      case 'preparing': return 'MediaGrab is preparing the file.';
      case 'downloading': return pct ? `MediaGrab is downloading the source · ${pct}%` : 'MediaGrab is downloading the source.';
      case 'processing': return pct ? `MediaGrab is processing the file · ${pct}%` : 'MediaGrab is processing the file.';
      case 'finished': return 'MediaGrab finished. Preparing the Firefox download…';
      case 'file_ready': return 'MediaGrab finished. Starting the Firefox download…';
      case 'download_retry': return 'Retrying the Firefox download…';
      case 'downloading_file': return 'MediaGrab finished. Firefox is saving the file…';
      case 'complete': return 'Saved to Firefox downloads.';
      case 'error': return 'MediaGrab could not download this post.';
      case 'download_failed': return 'Firefox could not save the file.';
      case 'cancelled': return 'Download cancelled.';
      case 'paused': return 'Download paused.';
      default: return 'Checking MediaGrab status…';
    }
  }

  function renderJob(job) {
    if (!job) return;
    state.job = job;
    showOnly('jobPanel');
    const active = Core.isServerActive(job);
    const terminal = ['complete', 'download_failed', 'error', 'cancelled', 'paused'].includes(job.status);
    els.jobTitle.textContent = job.title || 'Public media post';
    els.jobStatus.textContent = jobStatusText(job);
    els.jobIcon.textContent = job.status === 'complete' ? '✓' : ['error', 'download_failed'].includes(job.status) ? '!'
      : job.status === 'cancelled' ? '×' : '↓';

    els.progressWrap.hidden = !active;
    if (active) {
      const pct = Math.max(0, Math.min(100, Number(job.progress) || 0));
      els.progressBar.classList.toggle('indeterminate', pct <= 0);
      if (pct > 0) {
        els.progressBar.setAttribute('aria-valuenow', String(Math.round(pct)));
        els.progressFill.style.width = `${pct}%`;
        els.progressText.textContent = `${Math.round(pct)}% reported by MediaGrab`;
      } else {
        els.progressBar.removeAttribute('aria-valuenow');
        els.progressFill.style.width = '';
        els.progressText.textContent = 'Waiting for MediaGrab to report real progress…';
      }
    }

    const error = job.connectionError || job.error || job.downloadError || '';
    els.jobError.hidden = !error;
    els.jobError.textContent = error;
    const code = job.errorCode || (job.status === 'download_failed' ? job.downloadStatus : '');
    els.jobCode.hidden = !code;
    els.jobCode.textContent = code ? `Code: ${code}` : '';
    els.cancelBtn.hidden = !active;
    els.retryDownloadBtn.hidden = !['complete', 'download_failed'].includes(job.status);
    els.backBtn.hidden = !terminal;
    els.cancelBtn.disabled = state.busy;
    els.retryDownloadBtn.disabled = state.busy;
    els.backBtn.disabled = state.busy;
  }

  function retryAction(action) {
    if (action === 'start') {
      if (state.rawInfo && state.info) void startDownload();
      else void inspect();
    } else if (action === 'init') void init();
    else void inspect();
  }

  function handleError(error, { retry = null, allowOpen = true } = {}) {
    setBusy(false);
    if (error?.code === 'already_active' && error.job) {
      state.jobs.unshift(error.job);
      renderJob(error.job);
      return;
    }
    showOnly('noticePanel');
    const code = error?.code || 'failed';
    els.noticeTitle.textContent = ERROR_TITLES[code] || 'MediaGrab could not continue';
    els.noticeMessage.textContent = error?.message || 'Something went wrong. Please try again.';
    els.noticeCode.hidden = !code;
    els.noticeCode.textContent = code ? `Code: ${code}` : '';
    els.noticePrimary.hidden = true;
    els.noticeSecondary.hidden = true;
    els.noticePrimary.onclick = null;
    els.noticeSecondary.onclick = null;

    if (code === 'human_check_required') {
      els.noticePrimary.hidden = false;
      els.noticePrimary.textContent = 'Open MediaGrab to verify';
      els.noticePrimary.onclick = () => void openMediaGrab();
      if (retry) {
        els.noticeSecondary.hidden = false;
        els.noticeSecondary.textContent = 'Retry';
        els.noticeSecondary.onclick = () => retryAction(retry);
      }
    } else if (retry) {
      els.noticePrimary.hidden = false;
      els.noticePrimary.textContent = 'Try again';
      els.noticePrimary.onclick = () => retryAction(retry);
      if (allowOpen) {
        els.noticeSecondary.hidden = false;
        els.noticeSecondary.textContent = 'Open MediaGrab';
        els.noticeSecondary.onclick = () => void openMediaGrab();
      }
    }
  }

  async function init() {
    setBusy(true, 'Checking MediaGrab and reading this tab…');
    showOnly('pagePanel');
    const response = await send({ type: 'MEDIAGRAB_GET_STATE' });
    if (!response?.ok) {
      handleError(response?.error || { message: 'Could not read extension state.', code: 'extension_unavailable' }, { retry: 'init' });
      return;
    }
    state.compatibility = response.compatibility;
    state.jobs = Array.isArray(response.jobs) ? response.jobs : [];
    renderCompatibility();
    if (!state.compatibility?.ok) {
      handleError({ message: state.compatibility?.message || 'This Firefox version is not supported.', code: 'incompatible_firefox' }, { allowOpen: true });
      return;
    }

    let tab = null;
    try { [tab] = await browserApi.tabs.query({ active: true, currentWindow: true }); } catch { /* handled as unavailable */ }
    state.tabUrl = tab?.url || '';
    state.detected = /^https?:\/\//i.test(state.tabUrl) ? Core.detectMediaPage(state.tabUrl) : null;
    const active = state.jobs.find(Core.isActiveRecord);
    const latest = state.jobs[0];
    setBusy(false);
    if (active) renderJob(active);
    else if (latest?.url && latest.url === state.detected?.url) renderJob(latest);
    else renderPage();
  }

  async function inspect() {
    if (state.busy || !state.detected?.supported) return;
    setBusy(true, 'Asking MediaGrab to read this public post…');
    const response = await send({ type: 'MEDIAGRAB_INSPECT', url: state.detected.url });
    if (!response?.ok) {
      handleError(response?.error || { message: 'MediaGrab did not respond.', code: 'network' }, { retry: 'inspect' });
      return;
    }
    state.rawInfo = response.rawInfo;
    state.info = response.info;
    state.detected = response.detected || state.detected;
    setBusy(false);
    renderResult();
  }

  async function startDownload() {
    if (state.busy || !state.info?.canDownload) return;
    const selection = currentSelection();
    if (!selection) return;
    setBusy(true, 'Starting the real MediaGrab download…');
    const response = await send({
      type: 'MEDIAGRAB_START',
      url: state.detected.url,
      info: state.rawInfo,
      selection,
    });
    if (!response?.ok) {
      handleError(response?.error || { message: 'MediaGrab did not start the download.', code: 'network' }, { retry: 'start' });
      return;
    }
    state.jobs.unshift(response.job);
    setBusy(false);
    renderJob(response.job);
  }

  async function cancelJob() {
    if (state.busy || !state.job) return;
    setBusy(true, 'Cancelling on MediaGrab…');
    const response = await send({ type: 'MEDIAGRAB_CANCEL', id: state.job.id });
    if (!response?.ok) {
      handleError(response?.error || { message: 'Could not cancel the download.', code: 'network' }, { retry: 'init' });
      return;
    }
    setBusy(false);
    renderJob(response.job);
  }

  async function redownload() {
    if (state.busy || !state.job) return;
    setBusy(true, 'Asking Firefox to save the file again…');
    const response = await send({ type: 'MEDIAGRAB_REDOWNLOAD', id: state.job.id });
    if (!response?.ok) {
      handleError(response?.error || { message: 'Could not download the file again.', code: 'network' }, { retry: 'init' });
      return;
    }
    setBusy(false);
    renderJob(response.job);
  }

  function backToPage() {
    if (state.detected?.supported) renderPage();
    else void init();
  }

  async function openMediaGrab() {
    const target = Core.API_ORIGIN + '/app' + (state.detected?.supported ? `?url=${encodeURIComponent(state.detected.url)}` : '');
    try {
      await browserApi.tabs.create({ url: target });
      window.close();
    } catch {
      handleError({ message: 'Firefox could not open MediaGrab. Use the Open MediaGrab button again.', code: 'extension_unavailable' }, { allowOpen: false });
    }
  }

  els.inspectBtn.addEventListener('click', () => void inspect());
  els.downloadBtn.addEventListener('click', () => void startDownload());
  els.formatSelect.addEventListener('change', updateDownloadLabel);
  els.cancelBtn.addEventListener('click', () => void cancelJob());
  els.retryDownloadBtn.addEventListener('click', () => void redownload());
  els.backBtn.addEventListener('click', backToPage);
  els.openBtn.addEventListener('click', () => void openMediaGrab());
  els.blockedOpenBtn.addEventListener('click', () => void openMediaGrab());
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') window.close(); });
  if (!browserApi || !Core) {
    els.compatibility.textContent = 'Unavailable';
    els.compatibility.classList.add('error');
    els.pageHeading.textContent = 'Extension could not start';
    els.pageMessage.textContent = 'Reload the extension in Firefox and try again.';
    els.inspectBtn.disabled = true;
  } else {
    browserApi.runtime.onMessage.addListener((message) => {
      if (message?.type !== 'MEDIAGRAB_JOB_UPDATE' || !message.job) return;
      const index = state.jobs.findIndex((job) => job.id === message.job.id);
      if (index >= 0) state.jobs[index] = message.job;
      else state.jobs.unshift(message.job);
      if (state.job?.id === message.job.id || Core.isActiveRecord(message.job)) renderJob(message.job);
    });
    void init();
  }
})();
