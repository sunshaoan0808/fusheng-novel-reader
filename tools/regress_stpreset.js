/* ST 预设标签闭合 / 显示管线手动网络回归脚本（零依赖，CommonJS，Node >= 18）。
 *
 * 用途：把「宿醉 + 众生相」用真实模型多轮验证标签闭合与显示管线的做法固化。
 * 手动网络回归，不进 `npm test`；改 www/rp/preset.js 后手动复跑。
 *
 * 用法示例：
 *   # 快速自检：不联网，只加载预设、assemble 并打印消息数/system 长度
 *   node tools/regress_stpreset.js --dry-run
 *
 *   # 真实网关 3 轮回归（默认网关/模型，结果摘要逐轮打印）
 *   node tools/regress_stpreset.js
 *
 *   # 指定轮数/模型/网关，并把每轮完整原文与统计写入 JSON
 *   node tools/regress_stpreset.js --rounds 3 --model deepseek-v4.1-flash \
 *     --endpoint http://10.7.0.3:8317/v1 --out /tmp/regress.json
 *
 * 约束：
 * - 只读 www/rp/preset_zhongshengxiang.js 与 www/rp/preset.js，不修改业务代码。
 * - API key 仅从 /home/ubuntu/.hermes/config.yaml 的 custom:cpa 段读入内存，
 *   不打印、不写盘；错误消息截断到 200 字符。
 * - 真实模式下每轮最多请求网关一次；--dry-run 不联网。
 * - 网络/HTTP/解析/空内容等请求级失败会停止后续轮次（避免空耗超时），
 *   标签/显示校验失败则继续跑完剩余轮次，最终统一 process.exit(1)。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PRESET_ID = 'builtin_zhongshengxiang_claude43';
const DEFAULT_ROUNDS = 3;
const DEFAULT_MODEL = 'deepseek-v4.1-flash';
const DEFAULT_ENDPOINT = 'http://10.7.0.3:8317/v1';
const CONFIG_PATH = '/home/ubuntu/.hermes/config.yaml';
const ROUND_TIMEOUT_MS = 420000;
const MAX_TOKENS = 30000;
const TEMPERATURE = 0.88;
const ROOT = path.resolve(__dirname, '..');

const BASE_PARTS = {
  charName: '夏文嘉',
  userName: '我',
  persona: '我，宿醉醒来的母亲。',
  charDesc: '夏文嘉，青年，母亲的儿子，顽劣、以自我情感为先；清晨端着醒酒汤站在母亲床头。',
  charPers: '顽劣、偏执，说话半真半假。',
  scenario: '宿醉后的清晨，市中心公寓卧室，父亲一早出门。',
  examples: '',
  lore: '',
  loreBefore: ''
};

/* 3 条宿醉用户消息；--rounds 超过 3 时循环复用。 */
const USER_MESSAGES = [
  '头好疼……昨晚到底发生了什么？',
  '你端的是什么？谁让你进来的。',
  '你爸呢？他一早就出门了？'
];

const VOID_TAGS = {
  area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1,
  link: 1, meta: 1, param: 1, source: 1, track: 1, wbr: 1
};

/* 显示文本残留标签检查（按任务约定正则）。 */
const LEFTOVER_TAG_RE = /<\/?[A-Za-z][\w:-]*(?=[\s\/>])[^>]*>/g;

function truncate(s, n) {
  const t = String(s == null ? '' : s);
  return t.length > n ? t.slice(0, n) + '...' : t;
}

function usage() {
  return [
    'Usage: node tools/regress_stpreset.js [options]',
    '  --rounds <n>       轮数（默认 3）',
    '  --model <name>     模型（默认 ' + DEFAULT_MODEL + '）',
    '  --endpoint <url>   网关 base（默认 ' + DEFAULT_ENDPOINT + '）',
    '  --dry-run          不联网，只加载预设并 assemble 自检',
    '  --out <file>       把每轮完整原文与统计写入 JSON（默认不落盘）',
    '  -h, --help         显示用法'
  ].join('\n');
}

function parseArgs(argv) {
  const opts = {
    rounds: DEFAULT_ROUNDS,
    model: DEFAULT_MODEL,
    endpoint: DEFAULT_ENDPOINT,
    dryRun: false,
    out: null,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--rounds' || a.startsWith('--rounds=')) {
      let v = a.slice('--rounds='.length);
      if (a === '--rounds') {
        if (i + 1 >= argv.length) throw new Error('missing value for --rounds');
        v = argv[++i];
      }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1) throw new Error('invalid --rounds: ' + truncate(v, 40));
      opts.rounds = n;
    } else if (a === '--model' || a.startsWith('--model=')) {
      let v = a.slice('--model='.length);
      if (a === '--model') {
        if (i + 1 >= argv.length) throw new Error('missing value for --model');
        v = argv[++i];
      }
      if (!v) throw new Error('empty --model');
      opts.model = v;
    } else if (a === '--endpoint' || a.startsWith('--endpoint=')) {
      let v = a.slice('--endpoint='.length);
      if (a === '--endpoint') {
        if (i + 1 >= argv.length) throw new Error('missing value for --endpoint');
        v = argv[++i];
      }
      if (!v) throw new Error('empty --endpoint');
      opts.endpoint = v;
    } else if (a === '--out' || a.startsWith('--out=')) {
      let v = a.slice('--out='.length);
      if (a === '--out') {
        if (i + 1 >= argv.length) throw new Error('missing value for --out');
        v = argv[++i];
      }
      if (!v) throw new Error('empty --out');
      opts.out = v;
    } else {
      throw new Error('unknown argument: ' + truncate(a, 80));
    }
  }
  return opts;
}

/* 从 ~/.hermes/config.yaml 的 custom:cpa 段读取 api_key；只返回内存值，不打印。 */
function readCpaKey() {
  const txt = fs.readFileSync(CONFIG_PATH, 'utf8');
  const lines = txt.split(/\r?\n/);
  let start = -1;
  let baseIndent = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)custom:cpa:\s*(?:#.*)?$/);
    if (m) { start = i; baseIndent = m[1].length; break; }
  }
  if (start < 0) throw new Error('custom:cpa section not found in config');
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const ind = (line.match(/^\s*/) || [''])[0].length;
    if (ind <= baseIndent) break;
    const km = line.match(/^\s*api_key:\s*(.+?)\s*$/);
    if (!km) continue;
    let v = km[1].trim();
    if (!v) continue;
    if ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'")) {
      v = v.slice(1, -1);
    }
    if (v) return v;
  }
  throw new Error('api_key not found in custom:cpa section');
}

function loadPreset() {
  const store = new Map();
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); }
  };
  const sandbox = { console, localStorage, setTimeout, clearTimeout };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const files = [
    path.join(ROOT, 'www', 'rp', 'preset_zhongshengxiang.js'),
    path.join(ROOT, 'www', 'rp', 'preset.js')
  ];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(f, 'utf8'), sandbox, { filename: path.relative(ROOT, f) });
  }
  if (!sandbox.RP_PRESET || typeof sandbox.RP_PRESET.get !== 'function') {
    throw new Error('RP_PRESET not registered');
  }
  const preset = sandbox.RP_PRESET.get(PRESET_ID);
  if (!preset) throw new Error('preset not found: ' + PRESET_ID);
  if (!sandbox.RP_ST_REGEX) throw new Error('RP_ST_REGEX not registered');
  return { sandbox, preset };
}

function buildParts(history) {
  return Object.assign({}, BASE_PARTS, { history: history.slice() });
}

/* 独立标签栈检查：不调用 balanceTags，仅解析完整标签并报告未闭合开标签/孤立闭标签。
 * 标签名支持字母/中文开头 + 字母数字下划线冒号连字符（中文延续也一并支持），
 * 跳过 void 标签与自闭合标签；未闭合的截断尾部（无 '>'）自然不被匹配。 */
function checkTags(text) {
  const s = String(text == null ? '' : text);
  const unclosed = [];
  const orphan = [];
  const re = /<\s*(\/?)\s*([A-Za-z\u4e00-\u9fff][\w:\-\u4e00-\u9fff]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  const stack = [];
  let m;
  while ((m = re.exec(s))) {
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    const attrs = m[3] || '';
    if (VOID_TAGS[name]) continue;
    if (/\/\s*$/.test(attrs)) continue;
    if (!closing) {
      stack.push(name);
      continue;
    }
    let idx = -1;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i] === name) { idx = i; break; }
    }
    if (idx < 0) {
      orphan.push(name);
      continue;
    }
    // 闭合外层时，夹在中间的未闭合开标签也计为未闭合（balanceTags 会在此处补闭合）。
    for (let k = stack.length - 1; k > idx; k--) unclosed.push(stack[k]);
    stack.length = idx;
  }
  for (let i = stack.length - 1; i >= 0; i--) unclosed.push(stack[i]);
  return { unclosed, orphan };
}

function hasUnsafeBlock(html) {
  const s = String(html == null ? '' : html);
  return /<script/i.test(s) || /\bon\w*\s*=/i.test(s);
}

async function callGateway(opts, key, model, messages) {
  const base = String(opts.endpoint || DEFAULT_ENDPOINT).replace(/\/+$/, '');
  const url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ROUND_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify({
        model: model,
        messages: messages,
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
        stream: false
      }),
      signal: ac.signal
    });
    const bodyText = await res.text();
    if (res.status !== 200) {
      throw new Error('HTTP ' + res.status + ': ' + truncate(bodyText, 180));
    }
    let data;
    try {
      data = JSON.parse(bodyText);
    } catch (e) {
      throw new Error('invalid JSON response: ' + truncate(bodyText, 180));
    }
    const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
    const content = choice && choice.message ? choice.message.content : null;
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('empty content');
    }
    return {
      content: content,
      finishReason: choice.finish_reason == null ? null : choice.finish_reason,
      usage: data.usage == null ? null : data.usage
    };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('timeout after ' + Math.round(ROUND_TIMEOUT_MS / 1000) + 's');
    throw new Error(truncate((e && e.message) || String(e), 200));
  } finally {
    clearTimeout(timer);
  }
}

function validateRound(sandbox, preset, raw) {
  const errors = [];
  const rawCheck = checkTags(raw);
  let bal = '';
  let balCheck = { unclosed: [], orphan: [] };
  let balChanged = false;
  try {
    bal = sandbox.RP_ST_REGEX.balanceTags(raw);
    balChanged = bal !== raw;
    balCheck = checkTags(bal);
  } catch (e) {
    errors.push(truncate('balanceTags error: ' + ((e && e.message) || String(e)), 200));
  }
  if (balCheck.unclosed.length || balCheck.orphan.length) {
    errors.push(truncate('balanced still unbalanced: unclosed=' +
      JSON.stringify(balCheck.unclosed) + ' orphan=' + JSON.stringify(balCheck.orphan), 200));
  }
  let disp = { text: '', blocks: [] };
  let leftoverTags = [];
  let unsafeBlocks = [];
  try {
    disp = sandbox.RP_ST_REGEX.applyDisplay(raw, 'assistant', preset.regexScripts, { depth: 0 });
    if (!disp || typeof disp.text !== 'string' || !Array.isArray(disp.blocks)) {
      errors.push('applyDisplay returned invalid shape');
      disp = { text: '', blocks: [] };
    } else {
      leftoverTags = disp.text.match(LEFTOVER_TAG_RE) || [];
      if (leftoverTags.length) {
        errors.push(truncate('display leftover tags: ' + leftoverTags.slice(0, 5).join(' '), 200));
      }
      disp.blocks.forEach((b, i) => {
        if (hasUnsafeBlock(b)) unsafeBlocks.push(i);
      });
      if (unsafeBlocks.length) {
        errors.push('unsafe display blocks (script/on*=) at: ' + unsafeBlocks.join(','));
      }
    }
  } catch (e) {
    errors.push(truncate('applyDisplay error: ' + ((e && e.message) || String(e)), 200));
  }
  return {
    rawCheck,
    bal,
    balCheck,
    balChanged,
    disp,
    leftoverTags,
    unsafeBlocks,
    errors
  };
}

function compactResult(detail) {
  return {
    round: detail.round,
    ok: !detail.failed,
    failed: detail.failed,
    rawLen: detail.rawLen,
    balLen: detail.balLen,
    dispLen: detail.dispLen,
    blocks: detail.blocks,
    balChanged: detail.balChanged,
    finishReason: detail.finishReason,
    usage: detail.usage,
    elapsedMs: detail.elapsedMs,
    rawUnclosed: detail.rawUnclosed,
    rawOrphan: detail.rawOrphan,
    balUnclosed: detail.balUnclosed,
    balOrphan: detail.balOrphan,
    leftoverTags: detail.leftoverTags,
    unsafeBlocks: detail.unsafeBlocks,
    errors: detail.errors,
    warnings: detail.warnings || []
  };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error('error: ' + truncate((e && e.message) || String(e), 200));
    console.error(usage());
    process.exitCode = 1;
    return;
  }
  if (opts.help) {
    console.log(usage());
    return;
  }

  let loaded;
  try {
    loaded = loadPreset();
  } catch (e) {
    console.error('load error: ' + truncate((e && e.message) || String(e), 200));
    process.exitCode = 1;
    return;
  }
  const sandbox = loaded.sandbox;
  const preset = loaded.preset;

  if (opts.dryRun) {
    const history = [{ role: 'user', content: USER_MESSAGES[0] }];
    const msgs = sandbox.RP_PRESET.assemble(preset, buildParts(history));
    const systemLen = msgs.reduce((n, m) => n + (m.role === 'system' ? String(m.content || '').length : 0), 0);
    console.log(JSON.stringify({
      dryRun: true,
      preset: preset.id,
      prompts: Array.isArray(preset.prompts) ? preset.prompts.length : 0,
      regexScripts: Array.isArray(preset.regexScripts) ? preset.regexScripts.length : 0,
      messages: msgs.length,
      systemLen: systemLen
    }));
    return;
  }

  let key;
  try {
    key = readCpaKey();
  } catch (e) {
    console.error('config error: ' + truncate((e && e.message) || String(e), 200));
    process.exitCode = 1;
    return;
  }
  const redact = (s) => truncate(String(s).split(key).join('[REDACTED]'), 200);

  const history = [];
  const detailed = [];
  const summaries = [];
  let stopReason = null;
  let stoppedRemaining = 0;

  for (let r = 0; r < opts.rounds; r++) {
    const roundNo = r + 1;
    const userMsg = USER_MESSAGES[r % USER_MESSAGES.length];
    history.push({ role: 'user', content: userMsg });
    let promptMsgs = [];
    let promptChanged = false;
    let promptApplyError = null;
    try {
      const assembled = sandbox.RP_PRESET.assemble(preset, buildParts(history));
      promptMsgs = assembled;
      try {
        const applied = sandbox.RP_ST_REGEX.applyPrompt(assembled, preset.regexScripts,
          { userName: BASE_PARTS.userName, charName: BASE_PARTS.charName });
        if (Array.isArray(applied)) {
          promptChanged = JSON.stringify(applied) !== JSON.stringify(assembled);
          promptMsgs = applied;
        }
      } catch (e) {
        promptApplyError = redact((e && e.message) || String(e));
      }
    } catch (e) {
      const detail = {
        round: roundNo,
        failed: true,
        errors: [redact('assemble error: ' + ((e && e.message) || String(e)))],
        rawLen: 0,
        balLen: 0,
        dispLen: 0,
        blocks: 0,
        balChanged: false,
        finishReason: null,
        usage: null,
        elapsedMs: 0,
        rawUnclosed: [],
        rawOrphan: [],
        balUnclosed: [],
        balOrphan: [],
        leftoverTags: [],
        unsafeBlocks: []
      };
      detailed.push(detail);
      summaries.push(compactResult(detail));
      console.log(JSON.stringify(compactResult(detail)));
      stopReason = redact('assemble error: ' + ((e && e.message) || String(e)));
      stoppedRemaining = opts.rounds - roundNo;
      break;
    }

    const t0 = Date.now();
    let api;
    try {
      api = await callGateway(opts, key, opts.model, promptMsgs);
    } catch (e) {
      const elapsedMs = Date.now() - t0;
      const err = redact('round ' + roundNo + ': ' + ((e && e.message) || String(e)));
      const detail = {
        round: roundNo,
        failed: true,
        errors: [err],
        rawLen: 0,
        balLen: 0,
        dispLen: 0,
        blocks: 0,
        balChanged: false,
        finishReason: null,
        usage: null,
        elapsedMs: elapsedMs,
        rawUnclosed: [],
        rawOrphan: [],
        balUnclosed: [],
        balOrphan: [],
        leftoverTags: [],
        unsafeBlocks: [],
        promptMsgs: promptMsgs.length,
        promptChanged: promptChanged
      };
      detailed.push(detail);
      summaries.push(compactResult(detail));
      console.log(JSON.stringify(compactResult(detail)));
      stopReason = err;
      stoppedRemaining = opts.rounds - roundNo;
      break;
    }
    const elapsedMs = Date.now() - t0;
    const raw = api.content;

    // 像 app 一样把 assistant 原始文本存入 history，下一轮继续。
    history.push({ role: 'assistant', content: raw });

    const v = validateRound(sandbox, preset, raw);
    const errors = v.errors.slice();
    const warnings = [];
    if (promptApplyError) {
      // app 侧会捕获并告警，不阻断发送；这里记录但不单独判失败。
      warnings.push(redact('applyPrompt warning: ' + promptApplyError));
    }
    const failed = errors.length > 0;
    const detail = {
      round: roundNo,
      failed: failed,
      errors: errors.map(redact),
      warnings: warnings,
      userMessage: userMsg,
      rawLen: raw.length,
      balLen: v.bal.length,
      dispLen: v.disp.text.length,
      blocks: v.disp.blocks.length,
      balChanged: v.balChanged,
      finishReason: api.finishReason,
      usage: api.usage,
      elapsedMs: elapsedMs,
      rawUnclosed: v.rawCheck.unclosed,
      rawOrphan: v.rawCheck.orphan,
      balUnclosed: v.balCheck.unclosed,
      balOrphan: v.balCheck.orphan,
      leftoverTags: v.leftoverTags.slice(0, 20),
      unsafeBlocks: v.unsafeBlocks,
      promptMsgs: promptMsgs.length,
      promptChanged: promptChanged,
      raw: raw,
      balanced: v.bal,
      displayText: v.disp.text,
      blockHtml: v.disp.blocks
    };
    detailed.push(detail);
    const summary = compactResult(detail);
    summaries.push(summary);
    console.log(JSON.stringify(summary));
  }

  const failedCount = summaries.filter(s => s.failed).length;
  const summaryOut = { rounds: summaries.length, failed: failedCount, results: summaries };
  console.log(JSON.stringify(summaryOut));

  if (opts.out) {
    const outData = {
      generatedAt: new Date().toISOString(),
      preset: preset.id,
      model: opts.model,
      endpoint: opts.endpoint,
      requestedRounds: opts.rounds,
      rounds: summaries.length,
      failed: failedCount,
      stoppedEarly: !!stopReason,
      stopReason: stopReason,
      stoppedRemaining: stoppedRemaining,
      summary: summaryOut,
      results: detailed.map((d) => {
        const copy = Object.assign({}, d);
        if (copy.errors) copy.errors = copy.errors.map(redact);
        if (copy.warnings) copy.warnings = copy.warnings.map(redact);
        return copy;
      })
    };
    try {
      fs.writeFileSync(opts.out, JSON.stringify(outData, null, 2));
    } catch (e) {
      console.error('write --out error: ' + redact((e && e.message) || String(e)));
      process.exitCode = 1;
      return;
    }
  }

  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error('fatal: ' + truncate((e && e.message) || String(e), 200));
    process.exitCode = 1;
  });
}
