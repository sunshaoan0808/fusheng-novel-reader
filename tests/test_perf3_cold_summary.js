/* Exclusive cold trace attribution: nested intervals cannot inflate the budget. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cold-summary-'));
try {
  const event = (name, ts, dur, tid = 1) => ({ name, ts, dur, ph: 'X', pid: 1, tid });
  fs.writeFileSync(path.join(dir, 'cold-0.trace.json'), JSON.stringify([
    { name: 'thread_name', ph: 'M', pid: 1, tid: 1, args: { name: 'CrRendererMain' } },
    { name: 'domContentLoadedEventEnd', pid: 1, ts: 100000 },
    event('ParseHTML', 0, 40000), event('EvaluateScript', 10000, 20000),
    event('v8.compile', 10000, 5000), event('Layout', 50000, 10000),
    event('v8.parseOnBackground', 0, 100000, 2)
  ]));
  fs.writeFileSync(path.join(dir, 'cold-0.resources.json'), JSON.stringify({
    navigation: { domContentLoadedEventEnd: 100 }, paint: [], resources: []
  }));
  fs.writeFileSync(path.join(dir, 'cold-0.cpuprofile'), JSON.stringify({ nodes: [], samples: [], timeDeltas: [] }));
  const out = JSON.parse(execFileSync(process.execPath, ['e2e/perf-cold-summary.mjs', dir], { encoding: 'utf8' }));
  assert.deepEqual(out.exclusiveRendererMsMedian, { compile: 5, execute: 15, render: 10, html: 20, other: 0, gaps: 50 });
  assert.equal(Object.values(out.rows[0].exclusive).reduce((a,b) => a+b, 0), 100);
  assert.equal(out.eventMsMedian.EvaluateScript, 20, 'inclusive evidence remains available');
  console.log('perf3_cold_summary: 3 checks passed');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
