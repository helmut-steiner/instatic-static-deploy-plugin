const assert = require('node:assert/strict');
require('../plugin/local-server.js');
const values = {pair_key:'a'.repeat(64),password:'test-only'};
let get;
global.__plugin_exports.activate({cms:{
  settings:{get:k=>values[k]},
  routes:{public:{get:(path,fn)=>{
    assert.equal(path,'/export-settings');
    get=(key='')=>JSON.parse(fn({req:{headers:new Headers({'x-companion-key':key})}}).body);
  }}}
}});
assert.deepEqual(get().extra_public_files,['/robots.txt','/sitemap.xml','/favicon.ico']);
assert.equal(get().remote_enabled,false);
assert.ok(!get(values.pair_key).remote);
values.provide_sitemap=false;
values.robots_rules='User-agent: *\nDisallow: /test';
assert.deepEqual(get().extra_public_files,['/robots.txt','/favicon.ico']);
assert.equal(get().robots_rules,values.robots_rules);
values.remote_enabled=true;
for (const key of ['', 'a'.repeat(63), 'b'.repeat(64)]) assert.ok(!get(key).remote);
assert.equal(get(values.pair_key).remote.password,'test-only');
values.automatic=false;
assert.ok(!get(values.pair_key).remote);
console.log('Local plugin settings checks passed');
