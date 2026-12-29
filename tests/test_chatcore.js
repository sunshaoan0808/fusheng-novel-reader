const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource } = require("./lib_appsrc.js");
const src = appSource(WWW);

function extract(src, name){
  /* 参数可含默认调用（如 k = chatHistKey()），允许一层嵌套括号；
   * 箭头函数可为表达式体（saveWallpaper 现经 commitWall 串行提交），
   * 按括号平衡扫到语句结束的 ;，不只认块体。 */
  const params = "\\((?:[^()]|\\([^()]*\\))*\\)";
  const patterns = [
    "(?:let|const|var)\\s+" + name + "\\s*=\\s*(?:async\\s*)?" + params + "\\s*=>",
    "window\\." + name + "\\s*=\\s*(?:async\\s*)?" + params + "\\s*=>",
    "function\\s+" + name + "\\s*" + params + "\\s*\\{",
  ];
  for(const pattern of patterns){
    const m = src.match(new RegExp(pattern));
    if(!m) continue;
    if(m[0].includes("=>")){
      let depth = 0;
      for(let i = m.index + m[0].length; i < src.length; i++){
        const c = src[i];
        if(c === "(" || c === "{" || c === "[") depth++;
        else if(c === ")" || c === "}" || c === "]") depth--;
        else if(c === ";" && depth === 0) return src.slice(m.index, i);
      }
    }else{
      const start = src.indexOf("{", m.index);
      let depth = 0;
      for(let i = start; i < src.length; i++){
        if(src[i] === "{") depth++;
        else if(src[i] === "}" && --depth === 0) return src.slice(m.index, i + 1);
      }
    }
  }
  throw new Error("not found: " + name);
}

const store = Object.create(null);
let failWrites = false;
const localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { if(failWrites) throw new Error("quota"); store[k] = String(v); },
};
const ctx = { console, localStorage, Date, Math, JSON, String, Array, Object,
  rpToastOnce: () => {}, isQuotaErr: () => false };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(extract(src, "getHist"), ctx);
vm.runInContext(extract(src, "saveHist"), ctx);
const E = code => vm.runInContext(code, ctx);
let pass = 0, fail = 0;
const t = (name, condition) => condition ? pass++ : (fail++, console.log("FAIL:", name));

(async () => {
  const K = "nd_chat_r1_阿绫";
  const oldHistory = [{mid:"old-1", role:"user", content:"durable", ts:1}];
  const newHistory = [{mid:"new-1", role:"assistant", content:"not durable", ts:2}];
  localStorage.setItem(K, JSON.stringify(oldHistory));
  t("baseline reads durable history", E(`getHist(${JSON.stringify(K)})[0].content`) === "durable");

  /* A failed localStorage write must not make the in-memory read path claim the
   * uncommitted value was saved. This is the data-loss/state-consistency guard. */
  failWrites = true;
  const result = E(`saveHist(${JSON.stringify(K)}, ${JSON.stringify(newHistory)})`);
  t("saveHist reports failed durable write", result && result.durableSaved === false && result.ok === false);
  t("failed write does not replace durable history in cache",
    E(`getHist(${JSON.stringify(K)})[0].content`) === "durable");

  /* Wallpaper persistence has the same state-consistency boundary. */
  const wallKey = "nd_wallpaper_nd_chat_r1_阿绫";
  ctx.chatHistKey = () => K;
  ctx.wallStoreKey = () => wallKey;
  ctx.WALL_MEM = {};
  ctx.RP_STORE = { setItemAsync: async () => { throw new Error("quota"); },
    removeItemAsync: async () => { throw new Error("quota"); },
    getItemAsync: async () => { throw new Error("quota"); } };
  ctx._wallWrites = new Map();
  vm.runInContext(extract(src, "normWall"), ctx);
  vm.runInContext(extract(src, "commitWall"), ctx);
  vm.runInContext(extract(src, "wallWithOpts"), ctx);
  vm.runInContext(extract(src, "saveWallpaper"), ctx);
  E(`WALL_MEM[${JSON.stringify(K)}] = {url:"old-url",dim:3,blur:1}`);
  await E(`saveWallpaper("new-url", {dim:20, blur:4})`);
  t("failed wallpaper write restores previous in-memory value",
    E(`WALL_MEM[${JSON.stringify(K)}].url`) === "old-url"
      && E(`WALL_MEM[${JSON.stringify(K)}].dim`) === 3
      && E(`WALL_MEM[${JSON.stringify(K)}].blur`) === 1);

  /* Theme and global wallpaper writes have the same persistence boundary. */
  vm.runInContext(extract(src, "saveWallpaperTheme"), ctx);
  E(`WALL_MEM[${JSON.stringify(K)}] = {wpTheme:"old-theme",dim:3,blur:1}`);
  await E(`saveWallpaperTheme("new-theme")`);
  t("failed theme write restores previous in-memory value",
    E(`WALL_MEM[${JSON.stringify(K)}].wpTheme`) === "old-theme");

  ctx.GLOBAL_WALL_KEY = "nd_wallpaper_global";
  ctx.GLOBAL_WALL = {url:"old-global", dim:2, blur:1};
  vm.runInContext(extract(src, "saveGlobalWallpaper"), ctx);
  await E(`saveGlobalWallpaper("new-global", {dim:20, blur:4})`);
  t("failed global write restores previous in-memory value",
    E(`GLOBAL_WALL.url`) === "old-global" && E(`GLOBAL_WALL.dim`) === 2);

  vm.runInContext(extract(src, "clearGlobalWallpaper"), ctx);
  await E(`clearGlobalWallpaper()`);
  t("failed global clear restores previous in-memory value", E(`GLOBAL_WALL.url`) === "old-global");

  console.log(`chatcore: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
