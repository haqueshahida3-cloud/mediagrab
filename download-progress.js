// Pure presentation model: never advance progress with timers or mark transfer as completion.
export function downloadProgress(job) {
  const status=job?.status || 'idle';
  const value=Number(job?.progress);
  const known=job?.progress != null && job.progress !== '' && Number.isFinite(value) && value >= 0;
  const finished=status==='finished';
  const determinate=finished || (['downloading','paused'].includes(status) && known);
  const percent=finished?100:Math.max(0,Math.min(99,known?Math.floor(value):0));
  return {status,determinate,percent,active:['queued','preparing','downloading','processing'].includes(status)};
}
export function renderDownloadProgress(job,{escape=String,digits=String,stage=()=>job.status,bytes=()=>'',speed=()=>'',duration=()=>'',bn=false}={}) {
  const p=downloadProgress(job);
  const label=stage(job);
  const detail=[job.speed>0?speed(job.speed):'',Number.isFinite(job.eta)&&job.eta>=0?`${bn?'বাকি':'ETA'} ${duration(job.eta)}`:'',job.downloaded>0?bytes(job.downloaded):''].filter(Boolean).join(' · ');
  const percent=p.determinate?digits(p.percent)+'%':'—';
  return `<div class="dl-monitor${p.determinate?'':' is-indeterminate'}" data-state="${escape(p.status)}" style="--dl-progress:${p.percent}%" role="progressbar" aria-label="${escape(label)}" aria-valuemin="0" aria-valuemax="100"${p.determinate?` aria-valuenow="${p.percent}"`:''} aria-valuetext="${escape(label+' · '+percent)}"><span class="dl-ring" aria-hidden="true">${escape(percent)}</span><div class="dl-monitor-body"><div class="dl-monitor-heading"><b>${escape(label)}</b><span>${escape(percent)}</span></div><span class="dl-track" aria-hidden="true"><span></span></span>${detail?`<small>${escape(detail)}</small>`:''}</div></div>`;
}
