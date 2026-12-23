// P0 回归（2026-12-20）：明文 http 只在可调试包放行；正式包原生通道只走 https 且禁内网目标。
// 原生策略无法在 node 里跑 Java，这里对清单/Java/前端接线做契约断言（沿用 test_fspk_android 等做法）。
const fs = require('fs');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } }

const manifest = fs.readFileSync('android/AndroidManifest.xml', 'utf8');
const java = fs.readFileSync('android/src/com/ling/novelreader/MainActivity.java', 'utf8');
const build = fs.readFileSync('android/build.sh', 'utf8');
const netfetch = fs.readFileSync('www/rp/netfetch.js', 'utf8');
const quickcfg = fs.readFileSync('www/js/app_quickcfg.js', 'utf8');
const readme = fs.readFileSync('README.md', 'utf8');

// 1) 基础清单不得全局开明文；明文属性只能由 build.sh 在 DEBUG=1 时注入
ok(!/usesCleartextTraffic\s*=\s*"true"/.test(manifest), 'AndroidManifest.xml 不得写死 usesCleartextTraffic=true');
ok(!/usesCleartextTraffic/.test(manifest), '基础清单不应出现 usesCleartextTraffic');
ok(/if dbg == "1" and "usesCleartextTraffic" not in s/.test(build), 'build.sh 仅在 DEBUG=1（dbg==1）时注入明文属性');

// 2) 原生出口策略：按 FLAG_DEBUGGABLE 区分正式/可调试包
ok(/ndFetchDebuggable\(\)/.test(java) && /FLAG_DEBUGGABLE/.test(java), '原生应按 FLAG_DEBUGGABLE 判定可调试包');
ok(/if \(!"https"\.equals\(scheme\)\)/.test(java), '原生必须显式校验 scheme');
ok(/正式包仅允许 https 接口/.test(java), '正式包拒绝 http 时应回明确中文原因');
ok(/if \("http"\.equals\(scheme\)\)\{[\s\S]*?if \(!dbg\) return "正式包仅允许 https 接口/.test(java), 'http 仅 dbg 放行');
ok(/isLoopbackAddress\(\)/.test(java) && /isSiteLocalAddress\(\)/.test(java) && /isLinkLocalAddress\(\)/.test(java), '原生应拦环回/私网/链路本地地址');
ok(/0xfc/.test(java) && /100 && b1 >= 64/.test(java), '原生应拦 IPv6 ULA 与 CGNAT');
ok(/localhost/.test(java), '原生应拦 localhost 域名');
ok(/InetAddress\.getAllByName/.test(java), '正式包应对域名解析结果逐个地址复查');
// 拒绝消息要回传页面（不再是笼统的「请求被拒绝」）
ok(/final String deny = ndFetchUrlError\(url\);/.test(java) && /deny != null \? deny : "请求被拒绝"/.test(java), '拒绝原因应回传页面');

// 3) 前端不做第二套白名单：http(s) 都交原生判定，由原生回中文原因
ok(/var isHttp = \/\^https\?:\\\/\\\/\/i\.test/.test(netfetch), '前端仍把 http(s) 请求交原生通道');
ok(/正式包仅允许 https|仅可调试包/.test(netfetch), 'netfetch 注释说明明文只在可调试包放行');

// 4) 设置页 http 二次确认文案要说明正式包不支持 http
ok(/正式包只放行 https 接口/.test(quickcfg), 'http 确认文案应提示正式包仅支持 https');

// 5) README 安全说明同步
ok(/正式包.*只放行 `https:\/\/`.*拒绝环回\/私网/.test(readme), 'README 应说明正式包禁明文/禁内网');

console.log(`android_net_policy: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
