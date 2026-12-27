const fs = require('fs'), vm = require('vm'), assert = require('assert');
function env(files, extra = {}) {
  const store = new Map();
  const c = {console, setTimeout, clearTimeout, setInterval, clearInterval, AbortController, URL,
    localStorage: {getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k),key:i=>[...store.keys()][i],get length(){return store.size;}}, ...extra};
  c.window=c; vm.createContext(c);
  files.forEach(f=>vm.runInContext(fs.readFileSync('www/'+f,'utf8'),c,{filename:f}));
  return c;
}
module.exports={env,assert,fs};
