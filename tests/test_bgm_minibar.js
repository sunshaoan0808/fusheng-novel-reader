/* 背景音乐迷你条收纳回浮生小助手：不得再全局 fixed 浮在页面上。 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

let pass = 0, fail = 0;
function t(name, cond, extra){
  try{ assert.ok(cond, extra || ""); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function read(rel){ return fs.readFileSync(path.join(__dirname, "..", rel), "utf8"); }

const appBgm = read("www/js/app_bgm.js");
const style = read("www/style.css");
const assistant = read("www/js/app_chat_settings.js");
const index = read("www/index.html");

const ensureStart = appBgm.indexOf("function ensureMiniBar()");
const ensureEnd = appBgm.indexOf("function syncMiniBar()", ensureStart);
const ensureSeg = appBgm.slice(ensureStart, ensureEnd);
const syncStart = ensureEnd;
const syncEnd = appBgm.indexOf("function ensureSettingsEntry()", syncStart);
const syncSeg = appBgm.slice(syncStart, syncEnd);

t("浮生小助手有背景音乐迷你条槽位", assistant.includes('id="asst_bgm_slot"') && assistant.includes('class="asst_bgm_slot"'));
t("小助手打开时挂载迷你条", /mountModal\(w\);[\s\S]{0,200}bgmAssistantMount/.test(assistant));
t("app_bgm 导出 bgmAssistantMount", appBgm.includes("window.bgmAssistantMount = function()"));
t("ensureMiniBar 必须先找到小助手槽位", ensureSeg.includes('document.getElementById("asst_bgm_slot")') && /if\(!slot\) return null;/.test(ensureSeg));
t("ensureMiniBar 不再挂 document.body", !ensureSeg.includes("document.body.appendChild(mini)"));
t("ensureMiniBar 不再插 chatbar", !ensureSeg.includes("insertBefore(mini, bar)") && !ensureSeg.includes('querySelector(".chatbar")'));
t("ensureMiniBar 只追加到槽位", ensureSeg.includes("slot.appendChild(mini)"));
t("ensureMiniBar 复用已有 #bgmMini", /var mini = _id\(MINI_ID\);[\s\S]{0,40}if\(mini\) return mini;/.test(ensureSeg));
t("ensureMiniBar 无内联 onclick，走事件委托", !/onclick\s*=/i.test(ensureSeg) && /addEventListener\("click"/.test(ensureSeg) && /closest\("\[data-bgm-act\]"\)/.test(ensureSeg));
t("迷你条动作保留 open/mini-auto/mini-toggle/mini-next", ["open", "mini-auto", "mini-toggle", "mini-next"].every(a => ensureSeg.includes('act === "' + a + '"')));
t("迷你条点开背景音乐时先关小助手再开面板", /if\(act === "open"\)\{[\s\S]{0,160}closeAssistant[\s\S]{0,80}openBgmPanel/.test(ensureSeg));
t("syncMiniBar 不再操作 body 的 has-bgm-mini", !appBgm.includes("has-bgm-mini"));
t("syncMiniBar 无槽位时隐藏/不创建", /var slot = document\.getElementById\("asst_bgm_slot"\)/.test(syncSeg) && /if\(!mini\)\{[\s\S]{0,120}classList\.add\("hidden"\)/.test(syncSeg));
t("syncMiniBar 无当前曲目或面板打开时隐藏", /if\(!tr \|\| ui\.open\)\{[\s\S]{0,80}classList\.add\("hidden"\)/.test(syncSeg));
t("syncMiniBar 有曲目时移除 hidden", /classList\.remove\("hidden"\)/.test(syncSeg));
t("syncMiniBar 更新标题/待播按钮/播放暂停 aria-label", /bgmMiniTitle/.test(syncSeg) && /bgmMiniAuto/.test(syncSeg) && /aria-label/.test(syncSeg));
t("syncMiniBar 文案使用 textContent", /\.textContent\s*=/.test(syncSeg));
t("setupObserver 仍监听 #view 并同步", /MutationObserver/.test(appBgm) && /scheduleMiniSync/.test(appBgm) && /syncMiniBar\(\)/.test(appBgm));
t("app_bgm 无内联 onclick / alert", !/onclick\s*=/i.test(appBgm) && !/\balert\s*\(/.test(appBgm));

const cssStart = style.indexOf(".bgm-mini{");
const cssEnd = style.indexOf("/* ===== 小剧场交互面", cssStart);
const miniCss = style.slice(cssStart, cssEnd);
t("CSS .bgm-mini 不再 position:fixed", !/\.bgm-mini\{[^}]*position:fixed/.test(miniCss));
t("CSS 不再有 body.chatmode .bgm-mini / body.has-bgm-mini 规则", !miniCss.includes("body.chatmode .bgm-mini") && !miniCss.includes("body.has-bgm-mini"));
t("CSS 迷你条宽度随小助手容器 100%", /\.bgm-mini\{[^}]*width:100%/.test(miniCss) && /box-sizing:border-box/.test(miniCss));
t("CSS 有 .asst_bgm_slot 槽位与隐藏态", style.includes(".asst_bgm_slot") && /\.bgm-mini\.hidden\{ display:none !important; \}/.test(miniCss));
t("CSS 背景音乐面板仍用 --z-modal", /\.bgm-overlay\{[^}]*z-index:var\(--z-modal\)/.test(style));
t("CSS 窄屏媒体查询仍在", /@media \(max-width:380px\)\{[\s\S]*?\.bgm-mini-btn\{[^}]*width:36px/.test(miniCss));
t("小助手样式引用槽位", style.includes(".asst_bgm_slot{") && style.includes(".asst_bgm_slot:empty{"));
t("index 仍先加载 netfetch 再加载 app_bgm", index.indexOf("rp/netfetch.js") >= 0 && index.indexOf("app_bgm.js") > index.indexOf("rp/netfetch.js"));
t("bgm 不再引用原生 fetch 桥", !appBgm.includes("__apiFetch") && !appBgm.includes("Android.ndFetch"));
t("bgm 普通 fetch 通道保持", /root\.fetch/.test(read("www/rp/bgm.js")) && !read("www/rp/bgm.js").includes("root.__apiFetch"));

console.log(`bgm_minibar: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
