/* 酒馆角色卡输入格式与规范化层 (sapiA)。
 * 支持 V1/V2/V3 JSON、PNG chara/ccv3 与 CHARX 容器，输出稳定规范化数据与统一转换报告。
 * 命名空间: RP_CARDFORMAT。 */
const RP_CARDFORMAT = (function(){
"use strict";
function notImplemented(name){
  throw new Error("RP_CARDFORMAT." + name + " 尚未实现");
}
function parseCardInput(input, opts){ return notImplemented("parseCardInput"); }
function normalizeCardInput(input, opts){ return notImplemented("normalizeCardInput"); }
function detectFormat(input){ return notImplemented("detectFormat"); }
function reportText(result){ return notImplemented("reportText"); }
return {
  VERSION: 1,
  parseCardInput: parseCardInput,
  normalizeCardInput: normalizeCardInput,
  detectFormat: detectFormat,
  reportText: reportText,
};
})();
