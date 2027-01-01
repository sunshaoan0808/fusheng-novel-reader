/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* P1-7/P1-9 media and independent-section contracts. */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const shelf = fs.readFileSync('www/js/app_shelf.js', 'utf8');
const css = fs.readFileSync('www/style.css', 'utf8');
const app = fs.readFileSync('www/app.js', 'utf8');
let pass = 0;
function t(name, value){ assert.ok(value, name); pass++; }
const sb = {window:{}, document:{}, tabs:{querySelectorAll:()=>[]}, console, setTimeout, clearTimeout};
vm.createContext(sb);
vm.runInContext(shelf.slice(shelf.indexOf('function charCoverCls'), shelf.indexOf('// 角色卡画像')), sb);
sb.esc = s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const card = sb.charCardHTML({name:'画像"<',img:'https://img.test/a".jpg'});
t('角色卡尺寸及屏外lazy', /width="360" height="540" loading="lazy"/.test(card));
t('画像转义', card.includes('画像&quot;&lt;') && card.includes('a&quot;.jpg'));
t('回退防止循环', card.includes("this.onerror=null;this.src='bg/avatar_default.jpg'"));
t('响应式书封不被HTML height撑高', /\.bw-cover\{width:100%;height:auto;aspect-ratio:3\/4/.test(css));
t('banner固定比例', /\.runbanner\{[^}]*aspect-ratio:16\/7/.test(css));
t('banner不移除占位', !shelf.includes("this.closest('.runbanner').remove()"));
t('banner首屏优先', /width="1600" height="700" fetchpriority="high"/.test(shelf));
t('hero容器3/4', /\.charhero-link\{[^}]*aspect-ratio:3\/4/.test(css));
t('hero固定填充cover', /\.charhero\{[^}]*height:100%; object-fit:cover/.test(css));
t('hero首屏优先及原图入口', shelf.includes('href="${esc(cimg)}"') && shelf.includes('查看原图') && /width="600" height="800" fetchpriority="high"/.test(shelf));
t('hero失败不删除', !shelf.includes('onerror="this.remove()"'));
t('上传容器至少220px', /\.media-upload-preview\{[^}]*min-height:220px;aspect-ratio:16\/10/.test(css));
t('上传图转义及回退', app.includes('class="media-upload-preview"><img src="${escH(dataUrl)}"') && app.includes('alt="待识别图片" fetchpriority="high" onerror='));
t('长书单封面尺寸及回退', /class="bookcover gbk"[^>]*width="64" height="86" loading="lazy" onerror="this.onerror=null/.test(app));
t('静态脚本不涨', [...fs.readFileSync('www/index.html','utf8').matchAll(/<script\b[^>]*\bsrc=/g)].length <= 236); /* +rp/varblock.js / rp/vars.js (变量更新块+变量仓/EJS-lite) / +rp/outline.js (剧情面大纲) / +rp/ledger.js (事件账本) / +rp/calendar.js (历法/日期锚) / +rp/selfcheck.js (写作前自检) / +rp/lines.js (事件线生命周期) / +rp/blobstore.js +rp/imgstore.js (场景/定格图 blobstore ref) / +rp/space.js (间·局外聊天) / +rp/theater.js (小剧场·棱独立番外) / +rp/events.js +rp/darklines.js (GM 调度台/暗线池) / +rp/imglook.js (生图人物特征门控/以后不画/身高约束) / +rp/bgm.js +js/app_bgm.js (背景音乐 RP_BGM/面板/迷你条) / +rp/bgm_auto.js (背景音乐自适应选曲/手动接管锁) / +rp/theater_face.js +js/app_theater_face.js (小剧场交互面 JSON schema/渲染器) / +rp/openings5.js (角色卡五幕开场生成/本地自创开场) / +rp/pcomments.js +js/app_pcomments.js (晋江段评式段落评论 RP_PCOMMENTS/渲染) / +rp/points.js (点·每日日程 RP_POINTS/档案页) / +rp/theater_light.js +js/app_theater_light.js (自有轻量视觉小说剧场原型) / +rp/plotbranch.js (改命分支纯模块：断点/依赖失效/分支 prompt) / +rp/worldtick.js (世界推进纯模块：知识账/计划重算/事件状态机) / +rp/worldrules.js (世界规则引擎原型：行动校验/Datalog-lite/限跳传播) / +rp/divergence.js (剧情偏离报告纯模块：报告/摘要/归一化) / +rp/smallphone.js +js/app_smallphone.js (小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型) */
t('app行数上限', app.split('\n').length-1 <= 3000);
t('独立设置段落及书架第三项起延迟180px', /\.settings-fold:nth-of-type\(n\+3\), \.bookwall > \.bw-card:nth-child\(n\+3\)\{content-visibility:auto;contain-intrinsic-size:auto 180px;\}/.test(css));
t('前两组不延迟', css.includes('.settings-fold:nth-of-type(-n+2)'));
t('展开深链和嵌套字段测量白名单', /\.settings-fold\.open, \.settings-fold-focus-open,\s*\.settings-fold \.setcard, \.mehead\{content-visibility:visible;contain-intrinsic-size:none;\}/.test(css));
t('不在所有setcard或页面根上全局启用延迟', !/\.setcard\{content-visibility:auto/.test(css) && !/#view\{[^}]*content-visibility:auto/.test(css));
t('section标题安全区滚动偏移', /\.sec, \.setsec, \.secttl, section > h2, \.setcard > h3\{scroll-margin-top:calc\(64px \+ env\(safe-area-inset-top\)\);\}/.test(css));
t('折叠轨道和padding瞬时更新', /\.settings-fold-panel\{[^}]*transition:none;/.test(css) && /\.settings-fold-panel-inner\{[^}]*transition:none;/.test(css));
console.log(`p1_media: ${pass} pass, 0 fail`);
