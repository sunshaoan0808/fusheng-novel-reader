const assert=require('assert'),vm=require('vm');
let saved,refresh=0;
const c={URL,saveCfg(){throw Error('legacy')},LLM_UI:{refresh(){refresh++}},LLM:{resolve:()=>({base:'https://a.test',key:'test',model:'a'}),v2:{mode:()=> 'on',state:()=>({roles:{chat:{conn:'c'}}}),saveChat(x){saved=x;return true},saveRole(k,x){saved=x;return true}}}};
const src=require('fs').readFileSync(__dirname+'/../www/rp/commands.js','utf8');
vm.runInNewContext(src.slice(src.indexOf('var API_KEYS'),src.indexOf('\n}',src.indexOf('function cmdSetConfig'))+2),c);
c.cmdSetConfig({scope:'api',key:'model',value:'b'});assert.equal(saved.conn,'c');assert.equal(saved.model,'b');
c.cmdSetConfig({scope:'role',key:'distill',value:{pid:'d',model:'z'}});assert.equal(saved.conn,'d');
c.cmdSetConfig({scope:'api',key:'base',value:'https://b.test'});assert.equal(saved.key,'');assert.equal(refresh,3);
