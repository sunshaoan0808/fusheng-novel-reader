/* 生图默认种子 (2026-12-14): 仓库版恒为 null, 不带任何凭据。
 * 打包时构建树里这份文件会被注入真实种子 {name, base, key, model},
 * llm_roles.js 的 seedImageDefault 首次启动时消费一次。Key 绝不进仓库。 */
window.__IMG_SEED__ = null;
