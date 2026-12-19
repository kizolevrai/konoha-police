/* Three-way merge: concurrent edits to different records are kept; edits to
   the same record are never silently resolved by overwriting the server. */
(function (root) {
  function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]));
  }
  const keyOf = {
    ag: x => x.id,
    dr: x => x.aid,
    us: x => x.pseudo.toLowerCase(),
    logs: x => x.id ? 'id:' + x.id : 'old:' + JSON.stringify(x),
  };
  class Conflict extends Error {}
  function choose(base, local, remote, path) {
    if (equal(base,local)) return remote;
    if (equal(base,remote) || equal(local,remote)) return local;
    throw new Conflict(path);
  }
  function indexed(rows, key) {
    const count = new Map(), out = new Map();
    for (const row of rows) {
      const k = key(row), i = count.get(k) || 0;
      count.set(k,i+1);
      out.set(JSON.stringify([k,i]),row);
    }
    return out;
  }
  function merge(base, local, remote) {
    const result = {};
    for (const k of new Set([...Object.keys(remote),...Object.keys(local),...Object.keys(base)])) {
      const b=base[k], l=local[k], r=remote[k];
      let value;
      if (Object.hasOwn(keyOf,k) && [b,l,r].every(Array.isArray)) {
        const [bm,lm,rm]=[b,l,r].map(rows=>indexed(rows,keyOf[k]));
        value=[];
        for (const id of new Set([...rm.keys(),...lm.keys(),...bm.keys()])) {
          const row=choose(bm.get(id),lm.get(id),rm.get(id),k);
          if(row!==undefined)value.push(row);
        }
      } else {
        value=choose(b,l,r,k);
      }
      if(value!==undefined)Object.defineProperty(result,k,{value,enumerable:true,writable:true,configurable:true});
    }
    return result;
  }
  root.KonohaSync = { Conflict, equal, merge };
})(globalThis);
