import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function createContext(extra = {}) {
  const context = vm.createContext({
    console,
    URL,
    AbortController,
    DOMException,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    ...extra,
  });
  return context;
}

export function runScript(context, relativePath) {
  const filename = path.join(ROOT, relativePath);
  vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  return context;
}

export async function loadCore(extra = {}) {
  const context = createContext(extra);
  runScript(context, 'js/core.js');
  return context;
}

export async function loadApi(extra = {}) {
  const context = await loadCore(extra);
  runScript(context, 'js/api-client.js');
  return context;
}

export function jsonResponse(data, status = 200, headers = {}) {
  const normalized = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => normalized.get(name.toLowerCase()) || null },
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

export function createFetch(handler) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init, calls.length);
  };
  fetch.calls = calls;
  return fetch;
}

function event() {
  const listeners = [];
  return {
    listeners,
    addListener(listener) { listeners.push(listener); },
    removeListener(listener) { const i = listeners.indexOf(listener); if (i >= 0) listeners.splice(i, 1); },
  };
}

export function createBrowserMock({ version = '140.0', name = 'Firefox' } = {}) {
  const data = new Map();
  const alarms = new Map();
  const downloads = [];
  const messages = [];
  const tabCreates = [];
  const badge = { text: '', background: '', title: '' };
  let nextDownloadId = 1;

  const browser = {
    runtime: {
      id: 'test-id@mediagrab',
      getBrowserInfo: async () => ({ name, version }),
      getURL: (relative) => `moz-extension://test-id/${relative}`,
      onMessage: event(),
      onStartup: event(),
      onInstalled: event(),
      sendMessage: async (message) => { messages.push(message); throw new Error('No receiving popup'); },
    },
    storage: {
      local: {
        async get(keys) {
          if (typeof keys === 'string') return { [keys]: data.get(keys) };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map((key) => [key, data.get(key)]));
          if (keys && typeof keys === 'object') return Object.fromEntries(Object.entries(keys).map(([key, fallback]) => [key, data.has(key) ? data.get(key) : fallback]));
          return Object.fromEntries(data);
        },
        async set(values) { for (const [key, value] of Object.entries(values)) data.set(key, value); },
      },
    },
    alarms: {
      async create(name, info) { alarms.set(name, info); },
      async clear(name) { return alarms.delete(name); },
      async get(name) { return alarms.has(name) ? { name, ...alarms.get(name) } : undefined; },
      onAlarm: event(),
    },
    downloads: {
      async download(options) {
        const id = nextDownloadId++;
        downloads.push({ id, ...options, state: 'in_progress', startTime: new Date().toISOString() });
        return id;
      },
      async search(query = {}) {
        return downloads.filter((item) => Object.entries(query).every(([key, value]) => key === 'limit' || item[key] === value)).slice(0, query.limit ?? downloads.length);
      },
      onChanged: event(),
    },
    action: {
      async setBadgeText(value) { badge.text = value.text; },
      async setBadgeBackgroundColor(value) { badge.background = value.color; },
      async setTitle(value) { badge.title = value.title; },
    },
    tabs: {
      async create(options) { tabCreates.push(options); return { id: 1, ...options }; },
    },
  };

  return { browser, data, alarms, downloads, messages, tabCreates, badge };
}

export async function loadBackground(browser, extra = {}) {
  const context = await loadApi({ browser, ...extra });
  runScript(context, 'background.js');
  return context;
}

export const tick = () => new Promise((resolve) => setImmediate(resolve));
