// Documentation-only enhancement. No example is executed and no API request is sent.
const bn = document.documentElement.lang === 'bn';
const filter = document.getElementById('endpointFilter');
const rows = [...document.querySelectorAll('#endpointTable tbody tr')];
function filterRows() {
  const query = filter.value.trim().toLowerCase();
  let count = 0;
  for (const row of rows) {
    row.hidden = !row.textContent.toLowerCase().includes(query);
    if (!row.hidden) count++;
  }
  document.getElementById('endpointCount').textContent = bn ? `${count} / ${rows.length}টি দেখানো হচ্ছে` : `${count} of ${rows.length} shown`;
  document.getElementById('endpointEmpty').classList.toggle('hidden', count !== 0);
}
filter?.addEventListener('input', filterRows);
if (filter) filterRows();

for (const pre of document.querySelectorAll('.docs-workspace pre')) {
  const code = pre.querySelector('code');
  if (!code) continue;
  const frame = document.createElement('div'); frame.className = 'docs-code';
  const toolbar = document.createElement('div'); toolbar.className = 'docs-code-toolbar';
  const label = document.createElement('span'); label.textContent = 'Shell · cURL';
  const button = document.createElement('button'); button.type = 'button'; button.className = 'chip-btn'; button.textContent = bn ? 'কোড কপি করুন' : 'Copy code';
  const status = document.createElement('span'); status.className = 'docs-copy-status'; status.setAttribute('role', 'status');
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      status.textContent = bn ? 'কপি হয়েছে' : 'Copied';
    } catch {
      const range = document.createRange(); range.selectNodeContents(code);
      const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
      status.textContent = bn ? 'কপি হয়নি। নির্বাচিত কোড ম্যানুয়ালি কপি করুন।' : 'Copy unavailable. Copy the selected code manually.';
    }
  });
  toolbar.append(label, status, button);
  pre.before(frame); frame.append(toolbar, pre);
  pre.tabIndex = 0; pre.setAttribute('aria-label', bn ? 'স্ক্রল করা যায় এমন কোড উদাহরণ' : 'Scrollable code example');
}
