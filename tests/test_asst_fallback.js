const fs = require('fs'), vm = require('vm'), assert = require('assert/strict');
const source = fs.readFileSync(__dirname + '/../www/js/app_chat_settings.js','utf8');
const hooks = source.match(/function asstHooks\(think\)[\s\S]*?\n}/)[0];
const legacy = fs.readFileSync(__dirname + '/../www/rp/llm.js','utf8');
const abort = Object.assign(new Error('abort'), {name:'AbortError'});
async function check(method, backup, values, expected, models){
  const requests = [], notes = [];
  const call = async c => {
    requests.push(c.model);
    const value = values.shift();
    if(value instanceof Error) throw value;
    return method === 'callChatEx' && typeof value === 'string' ? {text:value} : value;
  };
  const ctx = {setTimeout, clearTimeout, AbortController, console, asstPlanRender(){},
    asstSay:t => notes.push(t), RP_NET:{complete:call,stream:call,completeTools:call},
    LLM:{resolve:role => role === 'assistBackup' ? backup : {model:'main'}}};
  ctx.window = ctx;
  if(backup === 'legacy'){
    ctx.localStorage = {getItem:k => k === 'nd_api_cfg_v1' ? JSON.stringify({model:'chat',asstModel:'main'}) : null};
    vm.runInNewContext(legacy,ctx);
  }
  const h = vm.runInNewContext(hooks + '\nasstHooks()',ctx);
  const result = await h[method]({},[],0,()=>{}).catch(e => e.message);
  assert.equal(result?.text ?? result, expected);
  assert.equal(requests.join(),models);
  assert.equal(notes.length,models.includes(',') ? 1 : 0);
}
(async()=>{
  const failures = [];
  for(const method of ['callChat','callChatStream','callChatEx']){
    const b = {model:'backup'}, empty = '模型没有返回内容，请重试';
    for(const [label,backup,values,expected,models] of [
      ['follow',{model:'chat',follow:true},['','bad'],empty], ['legacy','legacy',['','bad'],empty],
      ['same',{model:'main'},['','bad'],empty], ['abort',b,[abort,'bad'],'abort'],
      ['blank',b,[' ','ok'],'ok','main,backup'], ['placeholder',b,[' (空回复) ','ok'],'ok','main,backup'],
      ['both empty',b,['','(空回复)'],empty,'main,backup'], ['error+blank',b,[new Error('bad'),''],empty,'main,backup'],
      ['literal',b,['说明(空回复)'],'说明(空回复)']
    ]){
      try { await check(method,backup,values,expected,models || 'main'); }
      catch(e){ failures.push(`${method} ${label}: ${e.message}`); }
    }
  }
  await check('callChatEx',{model:'backup'},[{text:'',calls:[{name:'read'}]}],'','main');
  assert.equal(failures.length,0,failures.join('\n'));
  console.log('assistant fallback: 28 pass');
})().catch(e=>{ console.error(e); process.exitCode=1; });
