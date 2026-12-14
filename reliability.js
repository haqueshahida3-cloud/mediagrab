// Conservative client recovery: only safe reads are retried; mutations never replay automatically.
export function retryDelay(attempt, retryAfter, now = Date.now()) {
  const seconds = Number(retryAfter);
  const parsed = retryAfter && !Number.isFinite(seconds) ? Date.parse(retryAfter) - now : seconds * 1000;
  return Math.max(1000 * 2 ** Math.min(attempt, 5), Number.isFinite(parsed) ? parsed : 0);
}
export function transient(status) { return [408,429,502,503,504].includes(status); }
export function recoveryHint(code = '', bn = false) {
  if (/429|rate|throttl/i.test(code)) return bn ? 'সোর্সের সীমা এসেছে। কিছুক্ষণ অপেক্ষা করে Retry করুন।' : 'The source is rate limiting requests. Wait before retrying.';
  if (/403|private|login|auth|cookie|blocked/i.test(code)) return bn ? 'সোর্সে অনুমতি বা access সীমা আছে। Retry সেটি বাইপাস করে না।' : 'The source requires access or permission. Retry cannot bypass that restriction.';
  if (/expired|404/i.test(code)) return bn ? 'সার্ভারের কাজ বা ফাইল মেয়াদোত্তীর্ণ। Retry নতুন অনুরোধ পাঠাবে।' : 'The server job or file expired. Retry submits a new request.';
  if (/network|timeout|50[234]/i.test(code)) return bn ? 'সংযোগ পরীক্ষা করে Retry করুন।' : 'Check your connection, then retry.';
  return bn ? 'মূল লিংক ও উপলব্ধ ফরম্যাট পরীক্ষা করে Retry করুন।' : 'Check the original link and available format before retrying.';
}
