/* FCP-window exclusive renderer attribution; resource durations overlap CPU. */
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
if (!dir) throw new Error('Usage: node e2e/perf-fcp-summary.mjs trace-directory');
const median = a => { const s = [...a].sort((a,b)=>a-b), m = Math.floor(s.length/2); return s.length % 2 ? s[m] : (s[m-1]+s[m])/2; };
const rows = [];
for (const file of fs.readdirSync(dir).filter(f => /^cold-\d+\.trace\.json$/.test(f))) {
  const trace = JSON.parse(fs.readFileSync(path.join(dir,file)));
  const res = JSON.parse(fs.readFileSync(path.join(dir,file.replace('.trace.json','.resources.json'))));
  const main = trace.find(e => e.ph === 'M' && e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
  const dcl = trace.find(e => e.name === 'domContentLoadedEventEnd' && e.pid === main?.pid);
  const fcp = res.paint.find(e => e.name === 'first-contentful-paint')?.startTime;
  if (!main || !dcl || !Number.isFinite(fcp) || !Number.isFinite(res.navigation.domContentLoadedEventEnd)) throw new Error(`Missing renderer/navigation/FCP anchor: ${file}`);
  const start = dcl.ts - res.navigation.domContentLoadedEventEnd * 1000, end = start + fcp * 1000;
  const classify = n => n === 'ParseAuthorStyleSheet' ? 'css' : n === 'v8.compile' ? 'compile' : n === 'EvaluateScript' ? 'script' : /^(UpdateLayoutTree|Layout|PrePaint|Paint|Layerize)$/.test(n) ? 'render' : n === 'ParseHTML' ? 'html' : 'other';
  const priority = {css:6,compile:5,script:4,render:3,html:2,other:1};
  const totals = {css:0,compile:0,script:0,render:0,html:0,other:0,gaps:0}, points = [], scripts = {};
  for (const e of trace) {
    if (e.ph !== 'X' || e.pid !== main.pid || e.tid !== main.tid || !e.dur) continue;
    const a = Math.max(start,e.ts), b = Math.min(end,e.ts+e.dur);
    if (b <= a) continue;
    const k = classify(e.name); points.push([a,k,1],[b,k,-1]);
    if (e.name === 'EvaluateScript') { const name = (e.args?.data?.url || '').replace(/^https?:\/\/[^/]+\//,''); scripts[name]=(scripts[name]||0)+(b-a)/1000; }
  }
  points.sort((a,b)=>a[0]-b[0]); const active = {}; let last=start;
  for (const [t,k,d] of points) {
    const winner=Object.keys(active).filter(k=>active[k]>0).sort((a,b)=>priority[b]-priority[a])[0]||'gaps';
    totals[winner]+=(t-last)/1000; active[k]=(active[k]||0)+d; last=t;
  }
  totals.gaps+=(end-last)/1000;
  const resources=res.resources.filter(r=>r.startTime<fcp).map(r=>({name:r.name.replace(/^https?:\/\/[^/]+\//,''),start:r.startTime,end:r.responseEnd,bytes:r.encodedBodySize,ms:r.duration}));
  rows.push({fcp,totals,scripts,htmlBytes:res.navigation.encodedBodySize,resources});
}
if (!rows.length) throw new Error('No cold traces found: ' + dir);
const keys = [...new Set(rows.flatMap(r=>Object.keys(r.scripts)))];
console.log(JSON.stringify({n:rows.length,fcpMedian:median(rows.map(r=>r.fcp)),exclusiveMs:Object.fromEntries(Object.keys(rows[0].totals).map(k=>[k,median(rows.map(r=>r.totals[k]))])),scriptsInclusiveMs:Object.fromEntries(keys.map(k=>[k,median(rows.map(r=>r.scripts[k]||0))])),rows},null,2));
