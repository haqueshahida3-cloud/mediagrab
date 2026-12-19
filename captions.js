// Local-only SubRip/WebVTT parsing and safe WebVTT output helpers.
const stampToMs = (value) => {
  const m = String(value).trim().replace(',', '.').match(/^(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/);
  if (!m) return null;
  return ((+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000) + Number((m[4] || '').padEnd(3, '0'));
};
const msToStamp = (n) => {
  const ms = Math.max(0, Math.floor(Number(n) || 0));
  const hh = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const mm = String(Math.floor(ms / 60000) % 60).padStart(2, '0');
  const ss = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  const mmm = String(ms % 1000).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${mmm}`;
};

export function parseCaptions(text) {
  const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r/g, '').trim();
  const blocks = src.replace(/^WEBVTT[^\n]*\n+/i, '').split(/\n\s*\n/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const timingIndex = lines.findIndex((line) => line.includes('-->'));
    if (timingIndex < 0) continue;
    const [startRaw, endRaw] = lines[timingIndex].split('-->').map((x) => x.trim().split(/\s+/)[0]);
    const start = stampToMs(startRaw), end = stampToMs(endRaw);
    const body = lines.slice(timingIndex + 1).join('\n').trim();
    if (start === null || end === null || end <= start || !body) continue;
    cues.push({ index: cues.length + 1, start, end, text: body });
    if (cues.length >= 10000) break;
  }
  return cues;
}

export function formatWebVtt(cues) {
  const rows = Array.isArray(cues) ? cues : [];
  return `WEBVTT\n\n${rows.map((cue, i) => `${i + 1}\n${msToStamp(cue.start)} --> ${msToStamp(cue.end)}\n${String(cue.text || '').replace(/\r/g, '')}`).join('\n\n')}\n`;
}

export function captionSummary(cues) {
  const rows = Array.isArray(cues) ? cues : [];
  const total = rows.reduce((n, cue) => n + Math.max(0, (Number(cue.end) || 0) - (Number(cue.start) || 0)), 0);
  return { cues: rows.length, durationMs: rows.reduce((m, cue) => Math.max(m, Number(cue.end) || 0), 0), coveredMs: total };
}
