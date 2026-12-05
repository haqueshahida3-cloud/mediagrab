/* MediaGrab API client — only the endpoints that exist in app/main.py.
 * No remote code, user-configurable host, or arbitrary URL fetching.
 */
(function (root) {
  'use strict';

  const Core = root.MediaGrabCore;
  const ORIGIN = Core.API_ORIGIN;

  class MediaGrabError extends Error {
    constructor(message, code = 'failed', status = 0, extra = {}) {
      super(message);
      this.name = 'MediaGrabError';
      this.code = code;
      this.status = status;
      Object.assign(this, extra);
    }
  }

  function endpoint(path) {
    if (typeof path !== 'string' || !path.startsWith('/api/')) {
      throw new MediaGrabError('Invalid MediaGrab API path.', 'invalid_request');
    }
    let url;
    try { url = new URL(path, ORIGIN + '/'); } catch {
      throw new MediaGrabError('Invalid MediaGrab API path.', 'invalid_request');
    }
    if (url.origin !== ORIGIN) throw new MediaGrabError('Refusing to contact a different host.', 'invalid_request');
    return url.href;
  }

  function friendlyHttpError(status, data, retryAfter) {
    const serverCode = typeof data?.code === 'string' ? data.code : '';
    const serverMessage = typeof data?.error === 'string' ? data.error.trim() : '';
    if (status === 403 && serverCode === 'bot_check_required') {
      return new MediaGrabError(
        'MediaGrab needs a quick human check. Open MediaGrab to complete it, then retry. This extension does not bypass bot protection.',
        'human_check_required',
        status,
      );
    }
    if (status === 429) {
      return new MediaGrabError(
        serverMessage || 'MediaGrab is receiving too many requests. Wait a moment and try again.',
        serverCode || 'rate_limited',
        status,
        { retryAfter: Number(retryAfter) || 0 },
      );
    }
    if (status >= 500) {
      return new MediaGrabError(
        serverMessage || 'MediaGrab is having a server problem. Please try again in a moment.',
        serverCode || 'server_error',
        status,
      );
    }
    return new MediaGrabError(serverMessage || `MediaGrab returned HTTP ${status}.`, serverCode || `http_${status}`, status);
  }

  async function request(path, { method = 'GET', body, timeout = 30000, signal } = {}) {
    const url = endpoint(path);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
    const abortFromCaller = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', abortFromCaller, { once: true });
    }

    let response;
    try {
      response = await root.fetch(url, {
        method,
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
        headers: {
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError' && !timedOut) {
        throw new MediaGrabError('The request was cancelled.', 'aborted');
      }
      if (timedOut) {
        throw new MediaGrabError(
          'MediaGrab took too long to respond. Try again; if the service is waking up, wait a moment.',
          'timeout',
        );
      }
      throw new MediaGrabError(
        root.navigator?.onLine === false
          ? 'You appear to be offline. Reconnect and try again.'
          : 'Could not reach MediaGrab. Check your internet connection or try again.',
        'network',
      );
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abortFromCaller);
    }

    let data = null;
    try { data = await response.json(); } catch { /* A non-JSON error is handled below. */ }
    if (!response.ok) throw friendlyHttpError(response.status, data, response.headers?.get?.('retry-after'));
    if (!data || typeof data !== 'object') {
      throw new MediaGrabError('MediaGrab returned an empty or invalid response.', 'invalid_response', response.status);
    }
    return data;
  }

  async function getInfoDetails(url) {
    const detected = Core.detectMediaPage(url);
    if (!detected.supported) throw new MediaGrabError(detected.message, detected.code);
    const raw = await request('/api/info', {
      method: 'POST',
      body: { url: detected.url, playlist: false },
      timeout: 90000,
    });
    return { raw, info: Core.normalizeInfo(raw, detected.url) };
  }

  async function getInfo(url) {
    return (await getInfoDetails(url)).info;
  }

  async function startDownload(body) {
    const data = await request('/api/download', { method: 'POST', body, timeout: 30000 });
    if (!Core.validJobId(data.id)) {
      throw new MediaGrabError('MediaGrab did not return a valid download job.', 'invalid_response');
    }
    return data;
  }

  async function getJob(id) {
    if (!Core.validJobId(id)) throw new MediaGrabError('Invalid MediaGrab job ID.', 'invalid_job');
    const data = await request(`/api/jobs/${id}`, { timeout: 20000 });
    if (data.id !== id) throw new MediaGrabError('MediaGrab returned the wrong job.', 'invalid_response');
    return data;
  }

  async function cancelJob(id) {
    if (!Core.validJobId(id)) throw new MediaGrabError('Invalid MediaGrab job ID.', 'invalid_job');
    return request(`/api/jobs/${id}/cancel`, { method: 'POST', timeout: 20000 });
  }

  root.MediaGrabApi = Object.freeze({
    ORIGIN,
    MediaGrabError,
    request,
    getInfoDetails,
    getInfo,
    startDownload,
    getJob,
    cancelJob,
  });
})(globalThis);
