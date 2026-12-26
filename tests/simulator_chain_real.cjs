// Six real-book deterministic rule runs; stdout is the reproducible evidence artifact.
const sim=require('../www/rp/simulator');
global.window={__DATA__:{runs:{},rp_cards:{}}};
(async()=>{
  const rows=[];
  for(const id of ['honglou_full','qinganlu']){
    require('../www/data/run_'+id);require('../www/data/worldcard_'+id);
    const book=window['__WORLDCARD_'+id].directorDefinitions[0];
    const fields=window.__DATA__.rp_cards[id].find(c=>c.name===(id==='honglou_full'?'林黛玉':'凌安')).fields;
    for(const field of ['core_traits','temperament_type','values']){
      const t=await sim.run({book,fields,field,seed:73});
      rows.push({book:id,field,completed:t.completed,total:t.total,cost:t.cost,
        firstAction:t.points.find(p=>p.baseline.action!==p.variant.action)?.id,
        forks:t.points.filter(p=>p.baseline.branch?.taken!==p.variant.branch?.taken).map(p=>({id:p.id,
          baseline:p.baseline.branch,variant:p.variant.branch,events:[p.baseline.event,p.variant.event]})),
        trajectory:t.points.map(p=>({id:p.id,baseline:p.baseline.after,variant:p.variant.after,
          reactions:[p.baseline.reaction,p.variant.reaction]})),terminal:t.terminal});
    }
  }
  console.log(JSON.stringify(rows,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
