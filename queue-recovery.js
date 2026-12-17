// Only bounded, batched GETs; never replay a download-creation POST.
export async function readJobBatches(ids, api, timeoutMs = 20000) {
  const result = { jobs: [], missing: [] };
  for (let i = 0; i < ids.length; i += 100) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const data = await api('/api/jobs?ids=' + ids.slice(i, i + 100).join(','), { signal: controller.signal });
      result.jobs.push(...data.jobs); result.missing.push(...data.missing);
    } finally { clearTimeout(timer); }
  }
  return result;
}
