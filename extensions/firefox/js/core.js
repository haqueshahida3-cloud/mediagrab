/* MediaGrab Firefox extension — pure URL, API-shape and job helpers.
 * Classic script on purpose: Firefox MV3 event pages and the popup can share it
 * without a bundler, remote code, eval, or a build step.
 */
(function (root) {
  'use strict';

  const API_ORIGIN = 'https://mediagrab-ws9w.onrender.com';
  const MIN_FIREFOX_MAJOR = 140;
  const MAX_URL_LENGTH = 2048;
  const ACTIVE_SERVER_STATUSES = new Set(['queued', 'preparing', 'downloading', 'processing']);
  const ACTIVE_RECORD_STATUSES = new Set([
    'queued', 'preparing', 'downloading', 'processing', 'file_ready', 'download_retry', 'downloading_file',
  ]);
  const JOB_STATUSES = new Set([
    'queued', 'preparing', 'downloading', 'processing', 'finished', 'error', 'cancelled', 'paused',
    'file_ready', 'download_retry', 'downloading_file', 'complete', 'download_failed',
  ]);
  const PLATFORM_META = Object.freeze({
    facebook: Object.freeze({ label: 'Facebook', mark: 'f' }),
    instagram: Object.freeze({ label: 'Instagram', mark: 'ig' }),
    tiktok: Object.freeze({ label: 'TikTok', mark: 'tt' }),
    twitter: Object.freeze({ label: 'X / Twitter', mark: 'x' }),
  });
  const TRACKING_PARAMS = new Set([
    'fbclid', 'igsh', 'si', 'feature', 'ref_src', 'ref_url', 'share_id', 'share_source',
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'mibextid',
  ]);

  function fail(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  function parseHttpUrl(raw) {
    if (typeof raw !== 'string') return null;
    const value = raw.trim();
    if (!value || value.length > MAX_URL_LENGTH || /\s/.test(value)) return null;
    let url;
    try { url = new URL(value); } catch { return null; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname || url.username || url.password) return null;
    return url;
  }

  function hostIs(host, base) {
    const clean = String(host || '').toLowerCase().replace(/\.$/, '');
    return clean === base || clean.endsWith('.' + base);
  }

  function platformFor(url) {
    const host = url.hostname.toLowerCase();
    if (hostIs(host, 'facebook.com') || hostIs(host, 'fb.watch') || hostIs(host, 'fb.me')) return 'facebook';
    if (hostIs(host, 'instagram.com') || hostIs(host, 'instagr.am')) return 'instagram';
    if (hostIs(host, 'tiktok.com')) return 'tiktok';
    if (hostIs(host, 'x.com') || hostIs(host, 'twitter.com') || hostIs(host, 't.co')) return 'twitter';
    return null;
  }

  function cleanMediaUrl(raw) {
    const url = parseHttpUrl(raw);
    if (!url) return null;
    url.protocol = 'https:';
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
        url.searchParams.delete(key);
      }
    }
    const platform = platformFor(url);
    if (platform === 'twitter') url.searchParams.delete('s');
    url.searchParams.sort();
    return url.href;
  }

  function hasParam(url, name) {
    return Boolean(url.searchParams.get(name));
  }

  function isFacebookMediaPage(url) {
    const path = url.pathname.toLowerCase();
    const parts = path.split('/').filter(Boolean);
    if (['groups', 'marketplace', 'events'].includes(parts[0])) return false;
    if (path === '/watch/' || path === '/watch') return hasParam(url, 'v');
    if (path === '/video.php') return hasParam(url, 'v');
    if (path === '/story.php') return hasParam(url, 'story_fbid');
    if (path === '/permalink.php') return hasParam(url, 'story_fbid');
    if (path === '/photo.php') return hasParam(url, 'fbid');
    if (path === '/photo/' || path === '/photo') return hasParam(url, 'fbid');
    if (/^\/reel\/[a-z0-9_-]+\/?$/i.test(path)) return true;
    if (/^\/share\/[pvr]\/[a-z0-9_-]+\/?$/i.test(path)) return true;
    if (/^\/[^/]+\/(?:reel|videos|posts|permalink|photos)\/[^/]+(?:\/.*)?$/i.test(path)) return true;
    return false;
  }

  function isInstagramMediaPage(url) {
    const path = url.pathname.toLowerCase();
    return /^\/(?:p|reel|reels|tv)\/[a-z0-9_-]+\/?$/i.test(path)
      || /^\/share\/(?:p|reel|reels|tv)\/[a-z0-9_-]+\/?$/i.test(path);
  }

  function isTikTokMediaPage(url) {
    const path = url.pathname.toLowerCase();
    return /^\/@[^/]+\/(?:video|photo)\/\d{8,}(?:\/|$)/i.test(path)
      || /^\/t\/[a-z0-9_-]+\/?$/i.test(path);
  }

  function isXMediaPage(url) {
    const path = url.pathname.toLowerCase();
    return /^\/[^/]+\/(?:status|statuses)\/\d+(?:\/|$)/i.test(path)
      || /^\/i\/web\/(?:status|statuses)\/\d+(?:\/|$)/i.test(path);
  }

  /** Recognize a single public post, not merely a platform hostname. */
  function detectMediaPage(raw) {
    const url = parseHttpUrl(raw);
    if (!url) {
      return { supported: false, code: 'invalid_url', message: 'This tab does not have a valid public page address.' };
    }
    const platform = platformFor(url);
    if (!platform) {
      return {
        supported: false,
        code: 'unsupported_platform',
        message: 'This page is not supported. Open a public Facebook, Instagram, TikTok or X post.',
      };
    }

    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    let supported = false;
    let kind = 'post';
    if (platform === 'facebook') {
      if (hostIs(host, 'fb.watch') || hostIs(host, 'fb.me')) {
        supported = url.pathname.split('/').filter(Boolean).length > 0;
        kind = 'share';
      } else {
        supported = isFacebookMediaPage(url);
        kind = /^\/share\//i.test(url.pathname) ? 'share' : 'post';
      }
    } else if (platform === 'instagram') {
      if (hostIs(host, 'instagr.am')) {
        supported = url.pathname.split('/').filter(Boolean).length > 0;
        kind = 'share';
      } else {
        supported = isInstagramMediaPage(url);
        kind = /^\/share\//i.test(url.pathname) ? 'share' : 'post';
      }
    } else if (platform === 'tiktok') {
      if (hostIs(host, 'vm.tiktok.com') || hostIs(host, 'vt.tiktok.com')) {
        supported = url.pathname.split('/').filter(Boolean).length > 0;
        kind = 'share';
      } else {
        supported = isTikTokMediaPage(url);
        kind = /^\/t\//i.test(url.pathname) ? 'share' : 'post';
      }
    } else {
      if (hostIs(host, 't.co')) {
        supported = url.pathname.split('/').filter(Boolean).length > 0;
        kind = 'share';
      } else {
        supported = isXMediaPage(url);
      }
    }

    const cleaned = cleanMediaUrl(url.href);
    if (!cleaned) {
      return { supported: false, code: 'invalid_url', message: 'This page address is too long or invalid.' };
    }
    if (!supported) {
      return {
        supported: false,
        platform,
        code: 'unsupported_page',
        url: cleaned,
        message: `This ${PLATFORM_META[platform].label} page is not a single public media post. Open a video, reel, photo or carousel.`,
      };
    }
    return {
      supported: true,
      platform,
      kind,
      url: cleaned,
      host: url.hostname,
      message: kind === 'share'
        ? `${PLATFORM_META[platform].label} share link detected. MediaGrab will resolve the public post.`
        : `${PLATFORM_META[platform].label} public media link detected.`,
    };
  }

  function text(value, max) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  }

  function numberOrNull(value) {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function validVideoQuality(id) {
    return id === 'best' || (/^\d{3,4}$/.test(id) && Number(id) >= 100 && Number(id) <= 8640);
  }

  function normalizeOptions(raw) {
    const video = Array.isArray(raw?.video) ? raw.video : [];
    const audio = Array.isArray(raw?.audio) ? raw.audio : [];
    const options = [];
    const seen = new Set();
    for (const item of video) {
      if (!item || typeof item.id !== 'string' || !validVideoQuality(item.id)) continue;
      const key = `video:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({
        kind: 'video',
        quality: item.id,
        label: text(item.label, 24) || (item.id === 'best' ? 'Best available' : `${item.id}p`),
        res: numberOrNull(item.res),
      });
    }
    for (const item of audio) {
      if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]{1,16}$/i.test(item.id)) continue;
      const key = `audio:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({
        kind: 'audio',
        quality: item.id,
        label: text(item.label, 24) || item.id.toUpperCase(),
        detail: text(item.quality, 40),
      });
    }
    return options;
  }

  function thumbnailFor(raw) {
    if (typeof raw?.thumbnail !== 'string' || !raw.thumbnail.startsWith('/api/thumb?')) {
      return { path: null, url: null };
    }
    try {
      const url = new URL(raw.thumbnail, API_ORIGIN + '/');
      if (url.origin !== API_ORIGIN) return { path: null, url: null };
      return { path: raw.thumbnail, url: url.href };
    } catch { return { path: null, url: null }; }
  }

  /** Convert the real /api/info response into the only choices the popup may offer. */
  function normalizeInfo(raw, pageUrl) {
    if (!raw || typeof raw !== 'object' || !['video', 'gallery', 'playlist'].includes(raw.type)) {
      throw fail('invalid_response', 'MediaGrab returned an unrecognized response. Please try again.');
    }
    const detected = detectMediaPage(pageUrl);
    if (!detected.supported) throw fail(detected.code, detected.message);
    const thumb = thumbnailFor(raw);
    const base = {
      type: raw.type,
      url: detected.url,
      platform: detected.platform,
      title: text(raw.title, 200) || 'Public media post',
      thumbnail: thumb.url,
      thumbnailPath: thumb.path,
      mediaType: text(raw.media_type, 24) || raw.type,
      canDownload: false,
      blockedReason: '',
      warning: '',
      note: text(raw.note, 300),
      options: [],
      defaultSelection: null,
    };

    if (raw.type === 'playlist') {
      return {
        ...base,
        blockedReason: 'This link resolves to a playlist. Open MediaGrab to choose individual items.',
      };
    }

    if (raw.type === 'gallery') {
      const items = Array.isArray(raw.items) ? raw.items : [];
      const count = Number.isInteger(raw.count) && raw.count >= 0 ? raw.count : items.length;
      if (!count) throw fail('no_media', 'MediaGrab did not find any downloadable media at this link.');
      const counts = {};
      for (const key of ['image', 'video', 'audio']) counts[key] = numberOrNull(raw.counts?.[key]) || 0;
      return {
        ...base,
        count,
        counts,
        canDownload: true,
        note: base.note || (count > 1 ? 'Multiple items are saved as one ZIP file.' : ''),
        defaultSelection: { kind: 'gallery', quality: 'all', label: count === 1 ? '1 item' : `${count} items` },
      };
    }

    const options = normalizeOptions(raw);
    if (!options.length) {
      throw fail('no_media', 'MediaGrab did not find a downloadable video or audio track at this link.');
    }
    let blockedReason = '';
    if (raw.is_live) blockedReason = 'Live streams and upcoming premieres cannot be downloaded until they end.';
    else if (raw.too_long) blockedReason = 'This video exceeds MediaGrab\'s length limit. Open MediaGrab to use Trim.';
    const warnings = [];
    if (Number(raw.age_limit) > 0) {
      warnings.push('This post is age-restricted. MediaGrab may not be able to access it without server credentials.');
    }
    if (raw.formats_hidden) warnings.push('The source did not expose every quality. Only the listed options can be requested.');
    return {
      ...base,
      duration: numberOrNull(raw.duration),
      maxRes: numberOrNull(raw.max_res),
      isLive: Boolean(raw.is_live),
      tooLong: Boolean(raw.too_long),
      canDownload: !blockedReason,
      blockedReason,
      warning: warnings.join(' '),
      options,
      defaultSelection: options[0],
    };
  }

  /** Never let the popup invent a format or send an arbitrary request body. */
  function buildDownloadRequest(info, selection, pageUrl) {
    if (!info || !info.canDownload) throw fail('no_media', info?.blockedReason || 'No downloadable option is available.');
    const detected = detectMediaPage(pageUrl);
    if (!detected.supported) throw fail(detected.code, detected.message);
    if (info.url !== detected.url) throw fail('stale_info', 'These media details do not match the current tab. Check the page again.');
    const body = { url: detected.url };
    if (info.type === 'gallery') {
      if (selection?.kind !== 'gallery') throw fail('invalid_selection', 'Choose the gallery download option.');
      body.kind = 'gallery';
      body.items = [];
    } else {
      const option = info.options.find((item) => item.kind === selection?.kind && item.quality === selection?.quality);
      if (!option) throw fail('invalid_selection', 'That format is no longer available. Check the page again.');
      body.kind = option.kind;
      body.quality = option.quality;
      if (option.kind === 'video') body.label = option.label.slice(0, 24);
    }
    if (info.title) body.title = info.title.slice(0, 200);
    if (info.thumbnailPath) body.thumbnail = info.thumbnailPath;
    return body;
  }

  function validJobId(id) {
    return typeof id === 'string' && /^[a-f0-9]{16}$/.test(id);
  }

  function jobFileUrl(id) {
    if (!validJobId(id)) throw fail('invalid_job', 'MediaGrab returned an invalid job ID.');
    return `${API_ORIGIN}/api/jobs/${id}/file`;
  }

  function sanitizeFilename(value, fallback = 'media') {
    let name = String(value || '').normalize('NFC')
      .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s.]+|[\s.]+$/g, '')
      .slice(0, 180)
      .trim();
    if (!name) name = fallback;
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `_${name}`;
    return name;
  }

  function fallbackFilename(info, kind, quality) {
    const base = sanitizeFilename(info?.title || 'MediaGrab');
    const ext = kind === 'gallery' ? 'zip'
      : kind === 'audio' ? ({ m4a: 'm4a', opus: 'opus', flac: 'flac', wav: 'wav' }[quality] || 'mp3')
        : 'mp4';
    return `${base}.${ext}`;
  }

  function createJobRecord(job, request, info) {
    if (!job || !validJobId(job.id)) throw fail('invalid_response', 'MediaGrab did not return a valid download job.');
    if (!JOB_STATUSES.has(job.status)) throw fail('invalid_response', 'MediaGrab returned an unknown job status.');
    const now = Date.now();
    return {
      id: job.id,
      url: request.url,
      title: text(job.title || info.title, 200) || 'Public media post',
      kind: request.kind,
      quality: request.quality || (request.kind === 'gallery' ? 'all' : 'best'),
      label: text(job.label || request.label, 24),
      status: job.status,
      stage: text(job.stage, 40),
      progress: numberOrNull(job.progress) || 0,
      error: text(job.error, 500),
      errorCode: text(job.error_code, 60),
      filename: sanitizeFilename(job.filename || fallbackFilename(info, request.kind, request.quality)),
      createdAt: now,
      updatedAt: now,
      finishedAt: numberOrNull(job.finished) ? numberOrNull(job.finished) * 1000 : null,
      expires: numberOrNull(job.expires) ? numberOrNull(job.expires) * 1000 : null,
      fileReadyAt: null,
      downloadId: null,
      downloadStatus: null,
      downloadAttempts: 0,
      downloadError: '',
    };
  }

  function isServerActive(record) {
    return ACTIVE_SERVER_STATUSES.has(record?.status);
  }

  function isActiveRecord(record) {
    return ACTIVE_RECORD_STATUSES.has(record?.status);
  }

  function checkFirefoxCompatibility(browserInfo, missingApis = []) {
    const name = text(browserInfo?.name, 80);
    const version = text(browserInfo?.version, 40);
    const match = /^(\d+)/.exec(version);
    const major = match ? Number(match[1]) : 0;
    if (!/firefox/i.test(name)) {
      return { ok: false, version, message: 'This package requires Firefox. Load it with Firefox\'s Add-ons Manager.' };
    }
    if (major < MIN_FIREFOX_MAJOR) {
      return { ok: false, version, message: `MediaGrab requires Firefox ${MIN_FIREFOX_MAJOR} or newer.` };
    }
    if (missingApis.length) {
      return { ok: false, version, message: 'This Firefox build is missing required extension APIs. Update Firefox or continue in MediaGrab.' };
    }
    return { ok: true, version, message: `Firefox ${version} · Manifest V3` };
  }

  function formatDuration(seconds) {
    const total = Math.round(Number(seconds) || 0);
    if (!total) return '';
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h ? `${h}h ${m}m ${s}s` : m ? `${m}m ${s}s` : `${s}s`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (!n) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / (1024 ** i)).toFixed(i ? 1 : 0)} ${units[i]}`;
  }

  root.MediaGrabCore = Object.freeze({
    API_ORIGIN,
    MIN_FIREFOX_MAJOR,
    PLATFORM_META,
    detectMediaPage,
    cleanMediaUrl,
    normalizeInfo,
    buildDownloadRequest,
    createJobRecord,
    jobFileUrl,
    validJobId,
    sanitizeFilename,
    isServerActive,
    isActiveRecord,
    checkFirefoxCompatibility,
    formatDuration,
    formatBytes,
  });
})(globalThis);
