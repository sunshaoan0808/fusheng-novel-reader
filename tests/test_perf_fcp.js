/* First-paint loading order: retain appearance, CSS cascade, and genuine DOM. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('www/index.html', 'utf8');
const head = html.split('</head>')[0];
for (const name of ['securekey', 'escutil', 'varblock', 'vars', 'fileio', 'lazy', 'original_store']) {
  assert.ok(!head.includes('src="rp/' + name + '.js"'), name + ' follows real navigation');
  assert.ok(html.indexOf('id="mainnav"') < html.indexOf('src="rp/' + name + '.js"'));
  assert.ok(html.indexOf('src="rp/' + name + '.js"') < html.indexOf('src="startup.js"'));
}
const css = [...html.matchAll(/<link rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/g)];
assert.deepEqual(css.map(m => m[1]), ['style.css', 'rp/soul_warm.css', 'ui42.css', 'study.css', 'world.css', 'motion.css']);
assert.ok(css.every(m => !/media=|onload=/.test(m[0])), 'full canonical CSS remains blocking: no late style flash');
assert.ok(head.indexOf('RP_THEME.init()') < head.indexOf(css[0][0]));
assert.ok(head.indexOf('nd_font_scale') < head.indexOf(css[0][0]));
assert.ok(head.includes('src="rp/motion.js"') && head.includes('src="rp/theme.js"'));
assert.ok(html.includes('<main id="view"></main>'), 'no fake readiness content');
assert.ok(!html.includes('data-fcp-source'), 'no duplicated critical subset');
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(m[1]);
assert.ok((html.replace(/<!--[\s\S]*?-->/g, '').match(/<script\b/g) || []).length <= 180);
assert.ok(fs.readFileSync('www/app.js', 'utf8').split('\n').length < 3000);
console.log('perf_fcp: appearance/CSS/prerequisite/DOM/size contracts passed');
