// 进聊天转场：进场窗口降级 + 采样器空日志守卫 + 未提交三处改动锁
// 旧代码下应红，移植后转绿
const fs = require('fs'), path = require('path');
const WWW = process.env.WWW_DIR || path.join(__dirname, '..', 'www');
const rd = f => fs.readFileSync(path.join(WWW, f), 'utf8');
const css = rd('style.css'), core = rd('js/app_chat_core.js'), picker = rd('js/app_picker.js'), prefs = rd('js/app_prefs.js');
let p = 0, f = 0;
const t = (n, c) => { c ? (p++, console.log('  PASS ' + n)) : (f++, console.log('  FAIL ' + n)); };

// 1) 进场加 chat-entering，定时摘除，且在 view.innerHTML 之前
const iEnter = core.indexOf('classList.add("chat-entering")');
const iView = core.indexOf('view.innerHTML = `\n${chatBgHTML()}');
t('showChat 进场加 body.chat-entering', iEnter > 0);
t('chat-entering 在聊天页 innerHTML 之前加', iEnter > 0 && iView > 0 && iEnter < iView);
t('chat-entering 定时摘除', /setTimeout\([\s\S]{0,120}classList\.remove\("chat-entering"\)/.test(core));

// 2) 壁纸像素采样避开首帧，且丢弃切换壁纸后的过期回调
const bgOnload = core.slice(core.indexOf('probe.onload ='), core.indexOf('probe.onerror ='));
const mSample = bgOnload.match(/const\s+(\w+)\s*=\s*\(\)\s*=>\s*\{[\s\S]*?sampleBarColors\(probe\)/);
const sampleFn = mSample ? mSample[1] : '';
t('壁纸配色采样延后到首帧后（双 rAF 调度采样函数）', !!sampleFn && new RegExp('requestAnimationFrame\\(\\s*\\(\\)\\s*=>\\s*requestAnimationFrame\\(\\s*' + sampleFn + '\\s*\\)').test(bgOnload));
t('onload 内不再同步直调 sampleBarColors', !/filter\s*=\s*filter;\s*sampleBarColors\(probe\)/.test(bgOnload));
t('延后采样前校验壁纸仍匹配（过期回调丢弃）', /resolveChatBg\(\)\.url\s*!==\s*url\s*\)\s*return/.test(bgOnload));

// 3) CSS：进场窗口关毛玻璃 + 背景动画
t('CSS chat-entering 关 backdrop-filter', /body\.chatmode\.chat-entering \.chathead,[\s\S]*?backdrop-filter:none/.test(css));
t('CSS chat-entering 停 bglayer/bgchar 动画', /body\.chatmode\.chat-entering \.chatbg \.bglayer,[\s\S]*?animation:none/.test(css));
t('不引入常驻 will-change 到 bglayer', !/\.bglayer\{[^}]*will-change/.test(css));

// 4) 采样器空日志不读 scrollTop（守卫在读之前）
const tick = picker.slice(picker.indexOf('function __barSamplerTick'), picker.indexOf('function __barSamplerTick') + 1200);
const iGuard = tick.indexOf('children.length === 0');
const iRead = tick.indexOf('l.scrollTop');
t('采样器空 #chatlog 直接返回', iGuard > 0);
t('空日志守卫在读 scrollTop 之前', iGuard > 0 && iRead > iGuard);

// 5) 未提交三处改动锁
t('首屏同步渲染 12 条', /__INITIAL_MSGS = 12\b/.test(prefs));
t('关闭态抽屉 content-visibility:hidden', /\.drawer:not\(\.on\)\{\s*content-visibility:hidden/.test(css));
t('悬浮球隐藏态暂停 logo 动画', /#asst_fab\.away \.asst-logo \*\{\s*animation-play-state:paused/.test(css));

// 6) 非视觉副作用在首屏搭建完成后再后置到首帧之后
const iAfterChatPaint = core.indexOf('const __afterChatPaint');
const iPref = core.lastIndexOf('prefRecordChar(');
const iAmbient = core.lastIndexOf('ambientOnOpen()');
t('常聊偏好记录由聊天首帧后调度', iAfterChatPaint > 0 && iPref > iAfterChatPaint && core.slice(iAfterChatPaint, iPref).indexOf('requestAnimationFrame') >= 0);
t('主动消息检查由聊天首帧后调度', iAmbient > iAfterChatPaint && core.slice(iAfterChatPaint, iAmbient).indexOf('__afterChatPaint(') >= 0);

t('首帧后副作用在回调内捕获会话身份，切页后丢弃', /const __chatRunAfterPaint = CHAT\.runId, __chatNameAfterPaint = CHAT\.name;[\s\S]{0,260}CHAT\.runId !== __chatRunAfterPaint \|\| CHAT\.name !== __chatNameAfterPaint/.test(core));

console.log('transition_enter: ' + p + ' pass, ' + f + ' fail');
process.exit(f ? 1 : 0);
