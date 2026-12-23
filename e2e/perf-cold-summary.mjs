/* Summarize cold CDP evidence. Timelines overlap; totals are NOT additive. */
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
if (!dir) throw new Error('Usage: node e2e/perf-cold-summary.mjs evidence-directory');
const med = a => { a.sort((x,y)=>x-y); return a[Math.floor(a.length/2)]; };
const rows = [];
// Exclusive renderer wall-time buckets: nested compile/evaluate/HTML events must not
// be added together. Gaps include network waits AND scheduling, not network alone.
function exclusiveTimeline(trace, navigation) {
  const main = trace.find(e => e.ph === 'M' && e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
  const end = trace.find(e => e.name === 'domContentLoadedEventEnd' && e.pid === main?.pid)?.ts;
  if (!main || end == null) return null;
  const start = end - navigation.domContentLoadedEventEnd * 1000;
  const bucket = name => /^(v8.compile)$/.test(name) ? 'compile' : name === 'EvaluateScript' ? 'execute' :
    /^(UpdateLayoutTree|Layout|PrePaint|Paint|Layerize)$/.test(name) ? 'render' : name === 'ParseHTML' ? 'html' : 'other';
  const priority = { compile: 5, execute: 4, render: 3, html: 2, other: 1 };
  const points = [];
  for (const e of trace) {
    if (e.ph !== 'X' || e.pid !== main.pid || e.tid !== main.tid || !e.dur) continue;
    const a = Math.max(start, e.ts), b = Math.min(end, e.ts + e.dur);
    if (b > a) { const k = bucket(e.name); points.push([a, k, 1], [b, k, -1]); }
  }
  points.sort((a,b) => a[0]-b[0]);
  const active = {}, totals = { compile: 0, execute: 0, render: 0, html: 0, other: 0, gaps: 0 };
  let last = start;
  for (const [t,k,delta] of points) {
    const winner = Object.keys(active).filter(k => active[k] > 0).sort((a,b) => priority[b]-priority[a])[0] || 'gaps';
    totals[winner] += (t-last)/1000;
    active[k] = (active[k] || 0)+delta;
    last = t;
  }
  totals.gaps += (end-last)/1000;
  return totals;
}
for (const file of fs.readdirSync(dir).filter(f => /^cold-\d+\.trace\.json$/.test(f))) {
  const prefix = file.replace('.trace.json', '');
  const trace = JSON.parse(fs.readFileSync(path.join(dir, file)));
  const resources = JSON.parse(fs.readFileSync(path.join(dir, prefix + '.resources.json')));
  const profile = JSON.parse(fs.readFileSync(path.join(dir, prefix + '.cpuprofile')));
  const sums = {}, scriptByFile = {};
  for (const e of trace) {
    if (e.ph !== 'X') continue;
    sums[e.name] = (sums[e.name] || 0) + (e.dur || 0) / 1000;
    if (e.name === 'EvaluateScript') {
      const url = e.args?.data?.url || '';
      const name = url.replace(/^https?:\/\/[^/]+\//, '');
      scriptByFile[name] = (scriptByFile[name] || 0) + (e.dur || 0) / 1000;
    }
  }
  const nodes = new Map(profile.nodes.map(n=>[n.id,n]));
  const parents = new Map();
  for (const n of profile.nodes) for (const child of n.children || []) parents.set(child,n.id);
  const cpu = { bootInclusive: 0, jsonParseSelf: 0, storageSelf: 0, idle: 0, program: 0 };
  for (let i=0;i<(profile.samples || []).length;i++) {
    let id = profile.samples[i];
    const name = nodes.get(id)?.callFrame.functionName || '';
    const ms = profile.timeDeltas[i]/1000;
    if (name === '(idle)') cpu.idle += ms;
    if (name === '(program)') cpu.program += ms;
    if (/^(parse|JSON.parse)$/.test(name)) cpu.jsonParseSelf += ms;
    if (/^(getItem|setItem)$/.test(name)) cpu.storageSelf += ms;
    while (id != null) {
      if (nodes.get(id)?.callFrame.functionName === 'boot') { cpu.bootInclusive += ms; break; }
      id = parents.get(id);
    }
  }
  rows.push({ sums, scriptByFile, cpu, exclusive: exclusiveTimeline(trace, resources.navigation) || {}, dcl: resources.navigation.domContentLoadedEventEnd,
    fcp: resources.paint.find(p=>p.name==='first-contentful-paint')?.startTime || 0,
    resourceCount: resources.resources.length,
    scripts: resources.resources.filter(r=>r.initiatorType==='script').length,
    scriptBytes: resources.resources.filter(r=>r.initiatorType==='script').reduce((s,r)=>s+r.encodedBodySize,0),
    fonts: resources.resources.filter(r=>/\.woff2(?:$|\?)/.test(r.name)).map(r=>({name:r.name.split('/').pop(),ms:r.duration,bytes:r.encodedBodySize})),
    images: resources.resources.filter(r=>r.initiatorType==='img').map(r=>({name:r.name.split('/').pop(),ms:r.duration,bytes:r.encodedBodySize})) });
}
const medianFields = field => Object.fromEntries([...new Set(rows.flatMap(r=>Object.keys(r[field])))].map(k=>[k,med(rows.map(r=>r[field][k] || 0))]));
console.log(JSON.stringify({ samples: rows.length, dclMedian: med(rows.map(r=>r.dcl)), fcpMedian:med(rows.map(r=>r.fcp)),
  exclusiveRendererMsMedian: medianFields('exclusive'),
  eventMsMedian: medianFields('sums'), cpuMsMedian: medianFields('cpu'),
  scriptsByFileMsMedian: Object.fromEntries(Object.entries(medianFields('scriptByFile')).sort((a,b)=>b[1]-a[1])), rows },null,2));
