/* Synthetic FCP-window attribution: nested intervals must not double count. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcp-summary-'));
try {
  for (let i = 0; i < 2; i++) {
    const fcp = 100 + i * 20;
    fs.writeFileSync(path.join(dir, `cold-${i}.resources.json`), JSON.stringify({ navigation: { domContentLoadedEventEnd: 200, encodedBodySize: 123 }, paint: [{ name: 'first-contentful-paint', startTime: fcp }], resources: [] }));
    fs.writeFileSync(path.join(dir, `cold-${i}.trace.json`), JSON.stringify([
      { ph: 'M', name: 'thread_name', pid: 1, tid: 2, args: { name: 'CrRendererMain' } },
      { name: 'domContentLoadedEventEnd', pid: 1, ts: 1200000 },
      { ph: 'X', name: 'ParseHTML', pid: 1, tid: 2, ts: 1000000, dur: 100000 },
      { ph: 'X', name: 'EvaluateScript', pid: 1, tid: 2, ts: 1020000, dur: 40000, args: { data: { url: 'http://localhost/test.js' } } },
      { ph: 'X', name: 'v8.compile', pid: 1, tid: 2, ts: 1030000, dur: 10000 },
      { ph: 'X', name: 'Paint', pid: 9, tid: 2, ts: 1000000, dur: 100000 }
    ]));
  }
  const result = JSON.parse(execFileSync(process.execPath, ['e2e/perf-fcp-summary.mjs', dir], { encoding: 'utf8' }));
  assert.equal(result.fcpMedian, 110);
  assert.equal(result.exclusiveMs.html, 60);
  assert.equal(result.exclusiveMs.script, 30);
  assert.equal(result.exclusiveMs.compile, 10);
  assert.equal(result.exclusiveMs.gaps, 10);
  for (const row of result.rows) assert.equal(Object.values(row.totals).reduce((a,b) => a+b, 0), row.fcp);
  fs.unlinkSync(path.join(dir, 'cold-0.trace.json')); fs.unlinkSync(path.join(dir, 'cold-1.trace.json'));
  assert.throws(() => execFileSync(process.execPath, ['e2e/perf-fcp-summary.mjs', dir], { stdio: 'pipe' }), /No cold traces/);
  console.log('perf_fcp_summary: median, exclusive nesting, FCP boundary, renderer isolation, empty-input rejection passed');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
