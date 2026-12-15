const assert = require('node:assert/strict');
require('../plugin/local-server.js');
const values = {pair_key:'a'.repeat(64),password:'test-only'};
let get;
const routes={};
const timers=[];
global.setTimeout=(fn,ms)=>timers.push({fn,ms});
const admin=(name,body)=>routes[name]({body});
const claim=(key)=>get(key,true);
const report=(id,code,key)=>routes['/test-result']({body:{id,code},req:{headers:new Headers({'x-companion-key':key})}});

global.__plugin_exports.activate({cms:{
  settings:{get:k=>values[k]},
  routes:{
    post:(path,capability,fn)=>{assert.equal(capability,'plugins.configure');routes[path]=fn;},
    public:{post:(path,fn)=>{assert.equal(path,'/test-result');routes[path]=fn;},get:(path,fn)=>{
    assert.equal(path,'/export-settings');
    get=(key='',test=false)=>JSON.parse(fn({req:{headers:new Headers({'x-companion-key':key,'x-accept-connection-test':test?'1':'0'})}}).body);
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
values.remote_enabled=false;
Object.assign(values,{protocol:'ftps',username:'demo',host:'example.test',port:0});
const draft={protocol:'ftps',host:'example.test',port:0,username:'demo',password:'***',pair_key:'***',remote_root:'/demo'};
const start=body=>admin('/test-connection',body);
const status=id=>admin('/test-status',{id}).code;
const before=JSON.stringify(values);
assert.equal(start({}).code,'invalid');
for (const changed of [{host:'other.test'},{port:22},{username:'other'},{protocol:'ftp',allow_insecure_ftp:true},{pair_key:'b'.repeat(64)}]) {
  assert.equal(start({...draft,...changed}).code,'reenter');
}
assert.equal(start({...draft,pair_key:''}).code,'pair');
assert.equal(start({...draft,protocol:'ftp'}).code,'insecure');
assert.equal(start({...draft,protocol:'sftp'}).code,'host_key');
const {id}=start(draft);
assert.ok(id);
assert.equal(status(id),'queued');
assert.equal(start(draft).code,'busy');
assert.ok(!claim('wrong').test_job);
assert.ok(!get(values.pair_key).test_job);
const result=claim(values.pair_key);
assert.equal(result.test_job.target.password,'test-only');
assert.equal(result.test_job.id,id);
assert.ok(!result.remote);
assert.ok(!claim(values.pair_key).test_job);
assert.equal(status(id),'running');
assert.ok(!report(id,'ok','wrong').ok);
assert.ok(!report(id,'raw error text',values.pair_key).ok);
assert.ok(report(id,'ok',values.pair_key).ok);
assert.equal(status(id),'ok');
assert.equal(status('wrong'),'expired');
assert.ok(!report(id,'auth',values.pair_key).ok);
assert.equal(JSON.stringify(values),before);
const firstTime={...draft,host:'new.test',pair_key:'b'.repeat(64),password:'draft-only'};
const second=start(firstTime);
assert.equal(second.code,'queued');
assert.ok(!claim(values.pair_key).test_job);
assert.equal(claim(firstTime.pair_key).test_job.target.password,'draft-only');
assert.ok(report(second.id,'auth',firstTime.pair_key).ok);
assert.equal(status(second.id),'auth');
const third=start(draft);
const savedNow=Date.now;
Date.now=()=>savedNow()+30000;
timers.at(-1).fn();
assert.equal(status(third.id),'expired');
assert.ok(!claim(values.pair_key).test_job);
Date.now=savedNow;
assert.equal(JSON.stringify(values),before);
console.log('Read-only test routes passed');
