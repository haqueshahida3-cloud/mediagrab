import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers.mjs';

const context = await loadCore();
const Core = context.MediaGrabCore;
const plain = (value) => JSON.parse(JSON.stringify(value));

const SUPPORTED = [
  ['https://www.facebook.com/watch/?v=123456789', 'facebook', 'post'],
  ['https://www.facebook.com/reel/123456789/', 'facebook', 'post'],
  ['https://www.facebook.com/zuck/videos/123456789/', 'facebook', 'post'],
  ['https://www.facebook.com/zuck/posts/123456789', 'facebook', 'post'],
  ['https://www.facebook.com/zuck/photos/a.1/123456789/', 'facebook', 'post'],
  ['https://m.facebook.com/story.php?story_fbid=123&id=456', 'facebook', 'post'],
  ['https://www.facebook.com/photo.php?fbid=123456789', 'facebook', 'post'],
  ['https://www.facebook.com/share/p/AbCdEf12/', 'facebook', 'share'],
  ['https://fb.watch/AbCdEf12/', 'facebook', 'share'],
  ['https://fb.me/AbCdEf12', 'facebook', 'share'],
  ['https://www.instagram.com/p/CxYz1234567/', 'instagram', 'post'],
  ['https://www.instagram.com/reel/CxYz1234567/', 'instagram', 'post'],
  ['https://www.instagram.com/reels/CxYz1234567/', 'instagram', 'post'],
  ['https://www.instagram.com/tv/CxYz1234567/', 'instagram', 'post'],
  ['https://www.instagram.com/share/reel/BAabc123/', 'instagram', 'share'],
  ['https://instagr.am/p/CxYz1234567/', 'instagram', 'share'],
  ['https://www.tiktok.com/@user/video/7300000000000000000', 'tiktok', 'post'],
  ['https://m.tiktok.com/@user/photo/7300000000000000000', 'tiktok', 'post'],
  ['https://vm.tiktok.com/ZMabc123/', 'tiktok', 'share'],
  ['https://vt.tiktok.com/ZSabc123/', 'tiktok', 'share'],
  ['https://www.tiktok.com/t/ZTabc123/', 'tiktok', 'share'],
  ['https://x.com/user/status/1700000000000000000', 'twitter', 'post'],
  ['https://twitter.com/user/statuses/1700000000000000000', 'twitter', 'post'],
  ['https://mobile.twitter.com/user/status/1700000000000000000/photo/1', 'twitter', 'post'],
  ['https://x.com/i/web/status/1700000000000000000', 'twitter', 'post'],
  ['https://t.co/aBcDeF1234', 'twitter', 'share'],
];

for (const [url, platform, kind] of SUPPORTED) {
  test(`recognizes ${url}`, () => {
    const result = Core.detectMediaPage(url);
    assert.equal(result.supported, true, result.message);
    assert.equal(result.platform, platform);
    assert.equal(result.kind, kind);
    assert.ok(result.url.startsWith('https://'));
  });
}

const UNSUPPORTED = [
  'https://www.facebook.com/',
  'https://www.facebook.com/zuck',
  'https://www.facebook.com/groups/123/posts/456',
  'https://www.facebook.com/marketplace/item/123',
  'https://www.instagram.com/nasa/',
  'https://www.tiktok.com/@user',
  'https://x.com/home',
  'https://x.com/user',
  'https://example.com/watch?v=123',
  'https://facebook.com.evil.example/watch?v=123',
  'https://user:pass@x.com/user/status/123',
  'about:config',
  'file:///tmp/video.mp4',
  'not a url',
];

for (const url of UNSUPPORTED) {
  test(`rejects non-post or unsafe URL ${url}`, () => {
    assert.equal(Core.detectMediaPage(url).supported, false);
  });
}

test('normalizes public URLs without losing parameters MediaGrab needs', () => {
  const result = Core.detectMediaPage('http://www.facebook.com/watch/?v=123456789&utm_source=test&fbclid=abc#fragment');
  assert.equal(result.url, 'https://www.facebook.com/watch/?v=123456789');
  const story = Core.detectMediaPage('https://m.facebook.com/story.php?story_fbid=123&id=456&si=tracking');
  assert.equal(story.url, 'https://m.facebook.com/story.php?id=456&story_fbid=123');
  const x = Core.detectMediaPage('https://x.com/user/status/1700000000000000000?s=20');
  assert.equal(x.url, 'https://x.com/user/status/1700000000000000000');
});

test('rejects overlong URLs', () => {
  assert.equal(Core.detectMediaPage(`https://x.com/user/status/123?q=${'a'.repeat(2100)}`).supported, false);
});

const VIDEO_URL = 'https://x.com/user/status/1700000000000000000';
const rawVideo = {
  type: 'video',
  media_type: 'video',
  title: '  A real   title  ',
  thumbnail: '/api/thumb?u=https%3A%2F%2Fpbs.twimg.com%2Fa.jpg&s=abc',
  duration: 65,
  max_res: 1080,
  video: [
    { id: '1080', label: '1080p', res: 1080 },
    { id: '720', label: '720p', res: 720 },
    { id: '999999', label: 'Invented', res: 999999 },
    { id: '1080', label: 'Duplicate' },
  ],
  audio: [
    { id: 'mp3-320', label: 'MP3', quality: '320 kbps' },
    { id: 'm4a', label: 'M4A', quality: 'AAC · original' },
    { id: 'not a format', label: 'Bad' },
  ],
  formats_hidden: true,
  age_limit: 18,
};

test('normalizes only genuine API formats and exposes honest warnings', () => {
  const info = Core.normalizeInfo(rawVideo, VIDEO_URL);
  assert.equal(info.title, 'A real title');
  assert.equal(info.options.length, 4);
  assert.deepEqual(Array.from(info.options, (item) => `${item.kind}:${item.quality}`), ['video:1080', 'video:720', 'audio:mp3-320', 'audio:m4a']);
  assert.equal(info.defaultSelection.kind, 'video');
  assert.equal(info.thumbnail, 'https://mediagrab-ws9w.onrender.com/api/thumb?u=https%3A%2F%2Fpbs.twimg.com%2Fa.jpg&s=abc');
  assert.match(info.warning, /age-restricted/);
  assert.match(info.warning, /Only the listed options/);
  assert.equal(info.canDownload, true);
});

test('does not offer live or over-limit downloads', () => {
  const live = Core.normalizeInfo({ ...rawVideo, is_live: true }, VIDEO_URL);
  assert.equal(live.canDownload, false);
  assert.match(live.blockedReason, /Live streams/);
  const long = Core.normalizeInfo({ ...rawVideo, too_long: true }, VIDEO_URL);
  assert.equal(long.canDownload, false);
  assert.match(long.blockedReason, /Trim/);
});

test('playlists and empty media are honest fallbacks, not fake downloads', () => {
  const playlist = Core.normalizeInfo({ type: 'playlist', title: 'A playlist' }, VIDEO_URL);
  assert.equal(playlist.canDownload, false);
  assert.match(playlist.blockedReason, /choose individual items/);
  assert.throws(() => Core.normalizeInfo({ type: 'video', title: 'Empty', video: [], audio: [] }, VIDEO_URL), /did not find/);
  assert.throws(() => Core.normalizeInfo({ type: 'gallery', title: 'Empty', count: 0, items: [] }, VIDEO_URL), /did not find/);
});

test('gallery downloads use the real all-items backend workflow', () => {
  const info = Core.normalizeInfo({
    type: 'gallery', media_type: 'carousel', title: 'Photos', count: 3,
    counts: { image: 2, video: 1, audio: 0 }, items: [{}, {}, {}],
  }, VIDEO_URL);
  assert.equal(info.canDownload, true);
  assert.equal(info.defaultSelection.kind, 'gallery');
  assert.match(info.note, /ZIP/);
  const body = Core.buildDownloadRequest(info, info.defaultSelection, VIDEO_URL);
  assert.deepEqual(plain(body), { url: VIDEO_URL, kind: 'gallery', items: [], title: 'Photos' });
});

test('download requests cannot invent a format or smuggle extra fields', () => {
  const info = Core.normalizeInfo(rawVideo, VIDEO_URL);
  const body = Core.buildDownloadRequest(info, { kind: 'video', quality: '1080', label: 'Ignored', evil: true }, VIDEO_URL);
  assert.deepEqual(plain(body), {
    url: VIDEO_URL, kind: 'video', quality: '1080', label: '1080p', title: 'A real title',
    thumbnail: rawVideo.thumbnail,
  });
  assert.throws(() => Core.buildDownloadRequest(info, { kind: 'video', quality: '4320' }, VIDEO_URL), /no longer available/);
  assert.throws(() => Core.buildDownloadRequest(info, { kind: 'audio', quality: 'made-up' }, VIDEO_URL), /no longer available/);
  assert.throws(() => Core.buildDownloadRequest(info, info.defaultSelection, 'https://x.com/other/status/1700000000000000001'), /do not match/);
});

test('rejects unrecognized API responses and remote thumbnails', () => {
  assert.throws(() => Core.normalizeInfo({ type: 'mystery' }, VIDEO_URL), /unrecognized/);
  const info = Core.normalizeInfo({ ...rawVideo, thumbnail: 'https://evil.example/tracker.jpg' }, VIDEO_URL);
  assert.equal(info.thumbnail, null);
  assert.equal(info.thumbnailPath, null);
});

test('job IDs and file URLs are constructed, never trusted from response fields', () => {
  const id = 'a'.repeat(16);
  const info = Core.normalizeInfo(rawVideo, VIDEO_URL);
  const request = Core.buildDownloadRequest(info, info.defaultSelection, VIDEO_URL);
  const record = Core.createJobRecord({
    id, status: 'queued', title: 'Job title', filename: '../../unsafe.mp4', file_url: 'https://evil.example/file',
  }, request, info);
  assert.equal(record.filename, 'unsafe.mp4');
  assert.equal(Core.jobFileUrl(id), `https://mediagrab-ws9w.onrender.com/api/jobs/${id}/file`);
  assert.throws(() => Core.jobFileUrl('../evil'), /invalid job ID/);
  assert.throws(() => Core.createJobRecord({ id: 'bad', status: 'queued' }, request, info), /valid download job/);
});

test('filenames are safe for Firefox downloads', () => {
  assert.equal(Core.sanitizeFilename('../../a/b\\c:*?"<>|.mp4'), 'a b c .mp4');
  assert.equal(Core.sanitizeFilename('CON.mp4'), '_CON.mp4');
  assert.equal(Core.sanitizeFilename('...'), 'media');
});

test('Firefox compatibility is checked explicitly', () => {
  assert.equal(Core.checkFirefoxCompatibility({ name: 'Firefox', version: '140.0' }).ok, true);
  assert.equal(Core.checkFirefoxCompatibility({ name: 'Firefox', version: '139.0' }).ok, false);
  assert.equal(Core.checkFirefoxCompatibility({ name: 'Chrome', version: '140.0' }).ok, false);
  assert.equal(Core.checkFirefoxCompatibility({ name: 'Firefox', version: '140.0' }, ['downloads']).ok, false);
});

test('formatting helpers handle empty values', () => {
  assert.equal(Core.formatDuration(0), '');
  assert.equal(Core.formatDuration(3661), '1h 1m 1s');
  assert.equal(Core.formatBytes(0), '');
  assert.equal(Core.formatBytes(1024), '1.0 KB');
});
