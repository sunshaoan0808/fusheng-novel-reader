const fs=require('fs'),vm=require('vm');const {setup,assert}=require('./test_fix8a_storage');
function page(){const x=setup(),c=x.ctx;Object.assign(c,{NAV:'study',__backAction:null,document:{body:{classList:{add(){},remove(){},toggle(){},contains:()=>false}},getElementById:()=>null,querySelector:()=>null},view:{innerHTML:''},titleEl:{},subEl:{},esc:s=>String(s||''),jq:s=>String(s||''),icon:()=>'',__navToken:()=>1,__navStale:()=>false});c.setNav=n=>{c.NAV=n;if(n==='study')c.studyRouteShow();};for(const f of ['rp/escutil.js','rp/study_visual.js','js/app_study.js','js/app_study_router.js'])vm.runInContext(fs.readFileSync('www/'+f,'utf8'),c,{filename:f});return x;}
module.exports={page};
if(require.main===module){let failed=0;function t(n,f){try{f();console.log('PASS',n);}catch(e){failed++;console.error('FAIL',n,e.stack);}}
t('import exits never start',()=>{for(const exit of ['studyImportCancel','studyCancelImport','back']){const {ctx:c,E}=page();c.openStudy('courses');c.studyRouteNewCourse();assert.equal(E.load(),null);if(exit==='back'){assert.equal(typeof c.__backAction,'function');c.__backAction();}else c[exit]();assert.equal(c.STUDY_NAV.route,'courses');assert.equal(E.load(),null);}});
t('agreement unavailable not fake success',()=>{const {ctx:c}=page();let msg='';c.toast=s=>msg=s;c.studyRouteAgree();assert(!/已约下/.test(msg));assert(/尚未|暂未|未启用/.test(msg));});
t('review labels',()=>{const s=fs.readFileSync('www/js/app_study.js','utf8');assert(!s.includes('间隔翻倍'));assert(!s.includes('再多一天'));});
if(failed)process.exitCode=1;}
