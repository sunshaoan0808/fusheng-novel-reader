/* 第一批状态/主题真浏览器冒烟，独立服务防止串台。 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';
const root=path.resolve('www'), shots='/home/hatch/workspace/dispatch/ui-fix-shots';
fs.mkdirSync(shots,{recursive:true});
const server=http.createServer((req,res)=>{const f=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]==='/'?'/index.html':req.url.split('?')[0]));if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json'})[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch();let pass=0,fail=0;
function t(n,c){if(c)pass++;else{fail++;console.error('FAIL',n);}}
try{
 const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,isMobile:true});
 await page.addInitScript(()=>localStorage.setItem('nd_onboarded','1'));
 await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
 await page.waitForFunction(()=>typeof uiLoadBegin==='function');
 for(const theme of ['xuanzhi','xuanmo']){
  await page.evaluate(theme=>{RP_THEME.apply(theme,true);setNav('product');},theme);await page.waitForTimeout(300);
  await page.screenshot({path:`${shots}/书架-${theme}.png`});
  const fast=await page.evaluate(()=>{const html=view.innerHTML;const end=uiLoadBegin(()=>{},4);end();return html===view.innerHTML&&!document.getElementById('runload_pill');});t(`${theme}快请求保留页面`,fast);
  await page.evaluate(()=>{window.__uiEnd=uiLoadBegin(()=>{window.__uiRetried=true;},4);});
  await page.waitForTimeout(180);t(`${theme}120ms等待态`,await page.locator('#runload_pill').count()===1);
  await page.waitForTimeout(7900);t(`${theme}8s出口`,await page.locator('#runload_pill').innerText().then(s=>s.includes('仍在加载')&&s.includes('重试')));
  await page.screenshot({path:`${shots}/慢加载-${theme}.png`});
  await page.locator('#runload_pill button').click();t(`${theme}重试取消旧请求`,await page.evaluate(()=>window.__uiRetried&&!window.__uiEnd.current()));
  await page.evaluate(()=>{view.innerHTML=uiEmptyState({title:'暂无课程',reason:'先到书架选择作品。',primaryLabel:'去书架',primaryAction:"setNav('product')",secondaryLabel:'返回',secondaryAction:"setNav('create')"});});
  t(`${theme}空态44px`,await page.locator('.ui-empty-state .btn').first().evaluate(el=>el.getBoundingClientRect().height>=44));
  await page.screenshot({path:`${shots}/空态-${theme}.png`});
 }
 await page.emulateMedia({reducedMotion:'reduce'});
 t('骨架reduced-motion',await page.evaluate(()=>{view.innerHTML=skeletonHTML(3);return getComputedStyle(view.querySelector('.skel'),'::after').animationName==='none';}));
 console.log(`ui-firstbatch-smoke: ${pass} pass, ${fail} fail`);
}finally{await browser.close();server.close();}
process.exitCode=fail?1:0;
