/* Summarize cold CDP evidence. Timelines overlap; totals are NOT additive. */
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
if (!dir) throw new Error('Usage: node e2e/perf-cold-summary.mjs evidence-directory');
const med = a => { a.sort((x,y)=>x-y); return a[Math.floor(a.length/2)]; };
const rows = [];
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
  rows.push({ sums, scriptByFile, cpu, dcl: resources.navigation.domContentLoadedEventEnd,
    fcp: resources.paint.find(p=>p.name==='first-contentful-paint')?.startTime || 0,
    resourceCount: resources.resources.length,
    scripts: resources.resources.filter(r=>r.initiatorType==='script').length,
    scriptBytes: resources.resources.filter(r=>r.initiatorType==='script').reduce((s,r)=>s+r.encodedBodySize,0),
    fonts: resources.resources.filter(r=>/\.woff2(?:$|\?)/.test(r.name)).map(r=>({name:r.name.split('/').pop(),ms:r.duration,bytes:r.encodedBodySize})),
    images: resources.resources.filter(r=>r.initiatorType==='img').map(r=>({name:r.name.split('/').pop(),ms:r.duration,bytes:r.encodedBodySize})) });
}
const medianFields = field => Object.fromEntries([...new Set(rows.flatMap(r=>Object.keys(r[field])))].map(k=>[k,med(rows.map(r=>r[field][k] || 0))]));
console.log(JSON.stringify({ samples: rows.length, dclMedian: med(rows.map(r=>r.dcl)), fcpMedian:med(rows.map(r=>r.fcp)),
  eventMsMedian: medianFields('sums'), cpuMsMedian: medianFields('cpu'),
  scriptsByFileMsMedian: Object.fromEntries(Object.entries(medianFields('scriptByFile')).sort((a,b)=>b[1]-a[1])), rows },null,2));
