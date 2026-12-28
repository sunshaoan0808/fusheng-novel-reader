const B1 = require('../www/rp/backup.js');
const B2 = require('../www/rp/backup_pkg.js');
const R = require('../www/rp/backup_restore.js');
const old = 'nd_chat_original', incoming = 'nd_chat_run_a';
let pass = 0, fail = 0;
function check(name, ok) {
  if (ok) pass++;
  else { fail++; console.error('FAIL:', name); }
}

async function scenario(bytes, mode) {
  const data = new Map([[old, '[1]']]);
  let faults = 0, writes = 0, snapshot;
  const storage = {
    get length() { return data.size; },
    key: i => [...data.keys()][i] ?? null,
    getItem(k) {
      if (k === old && !faults) {
        if (mode === 'async') return null;
        faults++;
        throw new Error('IO');
      }
      return data.get(k) ?? null;
    },
    setItem(k, v) { writes++; data.set(k, String(v)); },
    removeItem(k) { writes++; data.delete(k); }
  };
  const store = mode === 'sync' ? null : {
    async getItemAsync(k) {
      if (k === old && mode === 'async') { faults++; throw new Error('IO'); }
      return data.get(k) ?? null;
    }
  };
  const bridge = {
    async write(name, bytes) { snapshot = Uint8Array.from(bytes); return { ok: true, name }; },
    async read() { return snapshot; }
  };
  let result, error;
  try { result = await R.restore(bytes, { storage, store, bridge, b1: B1, pkg: B2 }); }
  catch (e) { error = e; }
  check(mode + ': fault consumed', faults === 1);
  if (mode === 'fallback') {
    check('verified fallback snapshot', result?.ok && result.snapshot.verified && data.has(incoming));
  } else {
    check(mode + ': snapshot rejected', error?.code === 'snapshot' && error.message.includes(old));
    check(mode + ': zero business writes', writes === 0);
    check(mode + ': no snapshot published', !snapshot);
    check(mode + ': original unchanged', data.size === 1 && data.get(old) === '[1]');
  }
  // On the buggy implementation even a verified snapshot can lose the original.
  if (result?.rollback) {
    const rolled = await result.rollback();
    check(mode + ': rollback only removes new chat', rolled.ok && data.get(old) === '[1]' && !data.has(incoming));
  } else if (mode === 'fallback') check('fallback rollback available', false);
}

(async () => {
  const col = await B1.collect({ extraKeys: [incoming], store: { getSync: () => '[2]' } });
  const bytes = await B2.packBackup(B1.serialize(col), { compress: 'stored' });
  for (const mode of ['sync', 'async', 'fallback']) await scenario(bytes, mode);
  console.log(`backup_snapshot_read_error: ${pass} pass, ${fail} fail`);
  if (fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
