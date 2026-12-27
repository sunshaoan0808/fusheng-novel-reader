const {env,assert}=require('./anyp2_helpers.cjs');const c=env(['rp/distill_package.js','rp/commands.js']);const p=c.DISTILL_PACKAGE.createPackage('书');p.characters=[{name:'甲'}];c.DISTILL_PACKAGE.updatePackage(p);
(async()=>{const out=await c.RP_COMMANDS.get('distill_set_grade').run({pkgId:p.id,name:'甲',grade:'skeleton'},{});assert.match(String(out),/已把/);assert.equal(c.DISTILL_PACKAGE.getPackage(p.id).distillModes.甲,'skeleton');const cand=await c.RP_COMMANDS.get('distill_candidates').run({pkgId:p.id},{});assert.match(cand,/骨架/);
const fs=require('fs'),vm=require('vm'),src=fs.readFileSync('www/rp/distill_ui.js','utf8');
const S={fileName:'书',step:3,discovered:[{name:'旧'}],selected:{旧:true},charModes:{旧:'full'},plan:{old:true}};
const d=env([],{S,planGenSeq:0,dict:x=>Object.assign(Object.create(null),x||{}),DISTILL_PACKAGE:c.DISTILL_PACKAGE,savePrep:()=>{},render:()=>{}});
vm.runInContext(src.slice(src.indexOf('function syncDiscovered('),src.indexOf('function syncGrade(')),d);
assert(d.syncDiscovered({fileName:'书',discovered:[{name:'新'}],selected:{新:true},charModes:{新:'skeleton'}}).matched);
assert.equal(S.discovered[0].name,'新');assert.equal(S.charModes.新,'skeleton');assert(S.pkg);assert.equal(S.plan,null);
assert.equal(d.syncDiscovered({fileName:'别书'}).matched,false);console.log('Q18-1 pass')})().catch(e=>{console.error(e);process.exit(1)});
