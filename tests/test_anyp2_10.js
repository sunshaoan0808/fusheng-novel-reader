const {env,assert}=require('./anyp2_helpers.cjs');
const c=env(['rp/importflow.js']);
const input={p:['toast']}; const flow={card:{name:'A'},grants:input,script:{manifests:[{id:'p',capabilities:['toast']}]}};
const s=c.RP_IMPORTFLOW.createScriptSession(flow,{grants:input});
s.revoke('p'); assert.deepStrictEqual(input,{p:['toast']});
s.grant('p',['toast']); assert.equal(s.granted.p[0],'toast');
s.granted.p.push('evil'); assert.equal(s.isGranted('p','evil'),false);
s.revoke('p'); assert.equal(s.granted.p,undefined);
console.log('P2-10 pass');
