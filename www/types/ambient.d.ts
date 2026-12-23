/* 浮生 · tsc checkJs 手写环境声明（零侵入：只描述，不改任何运行时代码）
 *
 * 与 globals.generated.d.ts 的分工：
 *   - generated：源码里能扫到的跨文件共享名（window.X = … / UMD 导出 / IIFE root.X = …），由
 *               tools/gen_tsc_globals.js 从源码生成，勿手改；
 *   - 本文件：源码里**扫不到来源**的名字——由构建期 data.js 注入、由 Android WebView
 *               addJavascriptInterface 注入、或根本没有定义（见「幻影全局」）。
 *
 * 规则：这里只写"确定存在"或"确定被 typeof 守卫"的名字；类型按实际用法收窄，宁可 any 不瞎编。
 * CI：npm run typecheck（tools/typecheck.js）会先重跑生成器再比对基线。 */

/* ============ 构建期注入（data.js 由 tools/split_data.js 生成，不在 tsc 范围内） ============ */
interface NdRunIndexItem {
  run_id: string;
  novel: string;
  characters: string[];
  [k: string]: unknown;
}
interface NdDataIndex {
  index: NdRunIndexItem[];
  /** run_id → run 数据；run_*.js 按需加载后合入（rp/lazy.js RP_LAZY.ensureRun） */
  runs: Record<string, any>;
  /** novel → 角色卡数组 */
  rp_cards: Record<string, any[]>;
}
interface Window {
  /** www/data.js：`window.__DATA__={index,runs,rp_cards}` */
  __DATA__: NdDataIndex;
}
/** 浏览器脚本中也可裸名读取 __DATA__（如 rp/preset.js） */
declare var __DATA__: NdDataIndex;

/* ============ Android WebView 注入（MainActivity.java addJavascriptInterface(obj, "Android")) ============
 * 只在 APK 内存在；浏览器/测试环境为 undefined。所有调用点都先判存在。
 * 方法签名照抄 Java @JavascriptInterface，返回值按 JS 侧实际用法标注。 */
interface NdAndroidBridge {
  ndFetch(id: string, method: string, url: string, headers: string, body: string): void;
  ndFetchAbort(id: string): void;
  ndFileWrite(name: string, text: string): string;
  ndFileRead(name: string): string;
  ndFileDelete(name: string): boolean;
  ndFileSize(name: string): number;
  ndFileClear(): boolean;
  ndFileTotal(): number;
  ndFileList(): string;
  sharePng(base64Png: string, fileName: string): void;
  fspkPackBegin(fileName: string, totalBytes: number): string;
  fspkPackWrite(token: string, chunkBase64: string): boolean;
  fspkPackAbort(token: string): void;
  fspkPackEnd(token: string): boolean;
  fspkPackShare(fileName: string): void;
  sharePackFile(fileName: string, base64Pack: string): void;
  fspkPendingInfo(): string;
  fspkPendingChunk(seq: number): string;
  fspkPendingClear(): void;
  ndBackupWrite(name: string, base64: string): string;
  ndBackupRead(name: string): string;
  ndBackupList(): string;
  ndBackupDelete(name: string): string;
  ndBackupExportSAF(name: string, base64: string): void;
  ndBackupImportSAF(): void;
  ndSecretAvailable(): boolean;
  ndSecretPut(name: string, value: string): boolean;
  ndSecretGet(name: string): string;
  ndSecretDel(name: string): boolean;
  ndSecretClear(): boolean;
  notifyLocal(title: string, text: string): void;
  setKeepScreen(on: boolean): void;
  asrAvailable(): string;
  asrStart(lang: string, preferOffline: boolean): void;
  asrStop(): void;
  asrCancel(): void;
  recStart(): void;
  recStop(): string;
}
interface Window {
  Android?: NdAndroidBridge;
  /** 旧版桥名，fspk_export.js 逐个候选探测，APK 外为 undefined */
  FushengBridge?: NdAndroidBridge;
  NativeBridge?: NdAndroidBridge;
  FS_BRIDGE?: NdAndroidBridge;
}
/** Java 注入的桥在 WebView 里是全局名 `Android`（不挂 window 也能裸名访问） */
declare var Android: NdAndroidBridge | undefined;

/* ============ 其它外部注入（读取点全部有 typeof/|| 兜底，来源不在 www 源码里） ============ */
interface Window {
  /** 封面图映射：novel → url。读取点 (window.BOOKCOVER||{})[novel] */
  BOOKCOVER?: Record<string, string>;
  /** 构建产物 build-info.json 注入：{commit, vcode}。读取点 window.BUILD_INFO / window.__BUILD_INFO__ */
  BUILD_INFO?: { commit?: string; vcode?: number | string; [k: string]: any };
  __BUILD_INFO__?: { commit?: string; vcode?: number | string; [k: string]: any };
  /** 伏笔日历：rp/foreshadow.js 直读 window.__CAL__，run_*.js 拆包后按需合入 */
  __CAL__?: any[];
  /** 原著库索引与内容：www/data/originals_index.js 与按需加载的原文分包 */
  __ORIGINALS_INDEX__?: any[];
  __ORIGINALS__?: Record<string, any>;
  /** 经典导师内置包：www/data/classic_tutors/index.js */
  __CLASSIC_TUTORS__?: { cards?: Record<string, any>; [k: string]: any };
  /** 内置蒸馏包与开场：www/data/distill_pkg_*.js */
  __FS_BUILTIN_DISTILL_PKGS__?: any[];
  __FS_BUILTIN_DISTILL_OPENINGS__?: any[];
  /** 幻影：js/app_picker.js 只写不读 `if(window.__immState) window.__immState.visible = …`，无人定义 */
  __immState?: { visible: boolean };
}

/* ============ UMD 尾巴用的 CommonJS 名（fspk_*.js 在 Node 测试里跑，浏览器里不执行这段） ============
 * tsconfig types:[] 不引 @types/node；这里只声明最小形状。 */
declare function require(id: string): any;
declare var module: { exports: any };
/** fspk_*.js 在 Node 侧用的 Buffer（仅 Node 路径，浏览器不执行）；最小 any 声明消 TS2591 */
declare var Buffer: any;
/** fspk_*.js / importflow.js / scriptapi.js 在 Node 侧 require 的内置模块，最小 any 声明让 TS2792 不再报"找不到模块" */
declare module "crypto";
declare module "zlib";
declare module "vm";

/* ============ 幻影全局（Phantom globals）：被 typeof 守卫引用、但整个 www 没有任何定义 ============
 * 这些分支在运行时永远不走（typeof X === "function" 恒为 false）。声明成 `| undefined`
 * 让 tsc 如实反映"可能不存在"，同时消灭 TS2304 噪音；清理它们属于另一个工单，不在本次范围。
 *   - toast            : 47 处 `typeof toast === "function"`；www 里只有 IIFE 局部的 function toast（rp/aifill.js、rp/llm_adv.js、rp/llm_ui.js），不是全局
 *   - findCard         : www/rp/chat.js 的 findCard 定义在 IIFE 里，对外只经 RP.findCard 暴露（soul_orch.js 走的是对的路）
 *   - requestRegen / refreshSwitcher / refreshMessage : rp/chat_candidates.js 守卫后调用，无人定义
 *   - tProgress        : rp/assistant.js 一处
 *   - RP_LLM           : js/app_character.js / js/app_theater_light.js / rp/chat.js 守卫探测（实际模块为 LLM_ROLES）
 *   - RP_CHAT          : rp/sceneimg.js 守卫探测（实际模块为 RP）
 *   - uiMsg / uiAlert  : rp/emotion.js 守卫探测（实际函数为 uiMessage） */
declare var toast: ((msg: string) => void) | undefined;
declare var findCard: ((runId: string, name: string) => any) | undefined;
declare var requestRegen: ((...args: any[]) => void) | undefined;
declare var refreshSwitcher: ((...args: any[]) => void) | undefined;
declare var refreshMessage: ((...args: any[]) => void) | undefined;
declare var tProgress: ((...args: any[]) => void) | undefined;
declare var RP_LLM: { resolve?: (role: string) => any; config?: () => any; [k: string]: any } | undefined;
declare var RP_CHAT: { cleanOut?: (text: string) => string; [k: string]: any } | undefined;
declare var uiMsg: ((title: string, text: string) => void) | undefined;
declare var uiAlert: ((title: string, text: string) => void) | undefined;
