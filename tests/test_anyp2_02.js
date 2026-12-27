const {env,assert}=require('./anyp2_helpers.cjs');
let opened;const c=env(['rp/commands.js'],{NAV:'book',RP_CARDIMPORT:{find:n=>n==='卡A'?{name:n}:null},startChat:(r,n)=>opened=[r,n]});
assert.match(c.RP_COMMANDS.get('open_chat').run({name:'卡A'},{}),/已打开/); assert.equal(opened[0],'imported');console.log('P2-02 pass');
