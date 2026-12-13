/* API Key 与接口地址绑定（2026-12-13 安全审计 T-3）。
 *
 * 问题：nd_api_cfg_v1 的 base 与 key 是两个独立字段。用户改了接口地址、Key 输入框
 * 留空（"留空 = 沿用已保存的 Key"）时，旧地址的 Key 会被原样发给新地址，等于把
 * 凭证泄露给另一家服务。设置页/快速配置/命令面板三条写入口都有这个形态。
 *
 * 规则（fail-closed，最小实现）：
 *  1) 保存时：base 变了且用户没输入新 Key => 清空 Key，必须重新填；
 *  2) 读取时：cfg 带 keyBase（Key 归属地址）且与当前 base 不一致 => 丢弃 Key；
 *  3) 旧数据没有 keyBase：读时把当前 base 认作 Key 的归属（迁移信任一次），
 *     保存时一律补写 keyBase，之后改地址即触发 1)/2)。
 * 地址比较忽略首尾空白与末尾斜杠（https://a/ 与 https://a 视为同址）。
 * 与 fix/llm-config 分支的关系：该分支未合入本文件；多厂家厂家记录（llm_roles）
 * 另行补了同口径校验，合并时两处需对账。
 */
var RP_KEYBIND = (function(){
"use strict";
function normBase(b){
  return String(b == null ? "" : b).trim().replace(/\/+$/, "");
}
/* 保存路径：决定这次要落盘的 Key。typed 为空时只允许沿用"同址"的旧 Key。 */
function resolveKey(prev, newBase, typed){
  var t = String(typed == null ? "" : typed).trim();
  if(t) return t;
  prev = prev || {};
  var nb = normBase(newBase);
  if(!nb || !prev.key) return "";
  var kb = prev.keyBase ? normBase(prev.keyBase) : normBase(prev.base);
  return (kb && kb === nb) ? String(prev.key) : "";
}
/* 读取路径：请求组装前兜底，Key 归属地址与当前 base 不一致就不带 Key。 */
function scope(cfg){
  if(!cfg || typeof cfg !== "object") return cfg;
  var out = {};
  Object.keys(cfg).forEach(function(k){ out[k] = cfg[k]; });
  if(!out.key) return out;
  var nb = normBase(out.base);
  if(!nb){ out.key = ""; return out; }
  if(out.keyBase){
    if(normBase(out.keyBase) !== nb) out.key = "";
  }else{
    out.keyBase = out.base; /* 旧数据迁移：信任当前地址一次 */
  }
  return out;
}
return {normBase: normBase, resolveKey: resolveKey, scope: scope};
})();
if(typeof window !== "undefined"){ window.RP_KEYBIND = RP_KEYBIND; }
