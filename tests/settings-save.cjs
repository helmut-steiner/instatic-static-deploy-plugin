const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../plugin/local-server.js');
const defaults={automatic:true,poll_seconds:3,settle_seconds:6,provide_robots:true,
  robots_rules:'User-agent: *\nAllow: /',provide_sitemap:true,provide_favicon:true,
  public_origin:'http://localhost:3001',remote_enabled:false,protocol:'ftps',host:'example.test',port:0,
  username:'demo',remote_root:'/demo',passive:true,known_hosts:'',allow_insecure_ftp:false,delete_managed:false};
function fixture(extra={}) {
  const values={...defaults,password:'old-secret',ssh_key:'',pair_key:'a'.repeat(64),...extra};
  const posts={}, publicRoutes={}, writes=[];
  let replacement;
  global.__plugin_exports.activate({cms:{settings:{get:k=>values[k],getAll:()=>({...values}),
    replace:async next=>{writes.push({...next}); if(replacement) await replacement(next); Object.assign(values,next);}},
    routes:{post:(path,cap,fn)=>{assert.equal(cap,'plugins.configure');posts[path]=fn;},public:{post:(p,f)=>publicRoutes[p]=f,get:(p,f)=>publicRoutes[p]=f}}}});
  const base=()=>Object.fromEntries(Object.keys(defaults).map(k=>[k,values[k]]));
  const save=(changes,opts={})=>posts['/save-settings']({body:{base:base(),changes,...opts}});
  return {values,writes,base,save,posts,publicRoutes,replaceWith:fn=>{replacement=fn;}};
}

test('save preserves unchanged secrets, saves draft settings, returns no secrets',async()=>{
  const f=fixture();
  const res=await f.save({poll_seconds:12,robots_rules:'User-agent: *\nDisallow: /private'});
  assert.equal(res.code,'saved');assert.equal(f.values.poll_seconds,12);assert.equal(f.values.password,'old-secret');
  for(const k of ['password','ssh_key','pair_key']){assert.ok(!(k in f.writes[0]));assert.ok(!(k in res.settings));}
  assert.equal(Object.keys(res.settings).length,18);
  assert.ok(!JSON.stringify(res).includes('old-secret'));
  const next=await f.save({password:'fresh',ssh_key:''});
  assert.equal(next.code,'saved');assert.equal(f.values.password,'fresh');assert.equal(f.values.ssh_key,'');
  assert.ok(!JSON.stringify(next).includes('fresh'));
  assert.equal((await f.save({password:''})).code,'saved');assert.equal(f.values.password,'');
});

test('no upload enabled or active settings changed without explicit confirmation',async()=>{
  const f=fixture();
  assert.equal((await f.save({remote_enabled:true})).code,'confirm_upload');assert.equal(f.writes.length,0);
  assert.equal((await f.save({remote_enabled:true},{confirmUpload:true})).code,'saved');
  assert.equal((await f.save({poll_seconds:8})).code,'confirm_upload');
  assert.equal((await f.save({delete_managed:true},{confirmUpload:'true'})).code,'confirm_upload');
  assert.equal(f.writes.length,1);
  assert.equal((await f.save({remote_enabled:false})).code,'saved');
  assert.equal(f.values.remote_enabled,false);
});

test('new destinations and pairing keys cannot silently reuse existing secrets',async()=>{
  const f=fixture({ssh_key:'stored-key'});
  for(const change of [{host:'other.test'},{port:22},{username:'other'},{protocol:'sftp'},{known_hosts:'other-key'},{pair_key:'b'.repeat(64)}]) {
    assert.equal((await f.save(change)).code,'reenter');
  }
  assert.equal(f.writes.length,0);
  assert.equal((await f.save({host:'other.test',password:'replacement',ssh_key:''})).code,'saved');
  assert.equal(f.values.host,'other.test');assert.equal(f.values.ssh_key,'');
});

test('invalid inputs, stale baseline, and malformed changes cannot write',async()=>{
  const f=fixture();
  for(const change of [{poll_seconds:1},{settle_seconds:4},{port:65536},{port:1.5},{remote_enabled:'false'},
    {protocol:'ssh'},{public_origin:'http://example.test/path'},{password:'***'},{extra:'secret'},{pair_key:'bad'}]) {
    assert.notEqual((await f.save(change)).code,'saved');
  }
  const base=f.base();base.host='stale.test';assert.equal((await f.save({automatic:false},{base})).code,'conflict');
  assert.equal((await f.save({automatic:false},{base:{}})).code,'invalid_settings');
  assert.equal(f.writes.length,0);
});

test('upload configuration validates protocol, target, credentials and pairing',async()=>{
  const scenarios=[
    [{host:''},'invalid'],[{remote_root:'/demo/../etc'},'invalid'],[{pair_key:''},'pair'],
    [{protocol:'ftp'},'insecure'],[{protocol:'sftp'},'host_key'],[{password:''},'credentials']
  ];
  for(const [extra,code] of scenarios){const f=fixture(extra);assert.equal((await f.save({remote_enabled:true},{confirmUpload:true})).code,code);assert.equal(f.writes.length,0);}
});

test('concurrent save fails closed; persistence error is not echoed',async()=>{
  const f=fixture();let complete;
  f.replaceWith(()=>new Promise(resolve=>{complete=resolve;}));
  const pending=f.save({automatic:false});
  assert.equal((await f.save({poll_seconds:11})).code,'busy');complete();assert.equal((await pending).code,'saved');
  f.replaceWith(()=>{throw Error('private-error');});
  assert.deepEqual(await f.save({poll_seconds:11}),{code:'save_error'});
});
