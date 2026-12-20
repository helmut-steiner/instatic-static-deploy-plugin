const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const base = path.join(__dirname, '..', 'plugin');

// Import the actual admin ESM in an isolated VM. Only host modules are mocked;
// no real CMS, React renderer, companion, hosting server or browser is contacted.
async function loadApp(settings = {}, routes = { fetch() { throw Error('unexpected network'); } }) {
  const context = vm.createContext({ AbortController, AbortSignal, Date, setTimeout, clearTimeout,
    window: { location: { protocol: 'http:', hostname: 'localhost' }, confirm: () => true } });
  const state = [];
  let index = 0;
  const refs = [];
  let refIndex = 0;
  const cleanup = [];
  const createElement = (type, props, ...children) => ({ type, props: props || {}, children });
  const mocks = {
    '/runtime/react.js': { createElement, useState(initial) {
      const slot = index++;
      if (!(slot in state)) state[slot] = typeof initial === 'function' ? initial() : initial;
      return [state[slot], v => { state[slot] = typeof v === 'function' ? v(state[slot]) : v; }];
    }, useRef(initial) {
      const slot = refIndex++;
      return refs[slot] ??= { current: initial };
    }, useEffect(fn) { if (!cleanup.length) cleanup.push(fn()); } },
    '/runtime/host-hooks.js': { usePluginSettings: () => settings, usePluginRoutes: () => routes },
    '/runtime/host-ui.js': Object.fromEntries(
      ['Button','Card','Heading','Input','Select','Stack','Switch','Text','Textarea'].map(x => [x, x]))
  };
  const source = new vm.SourceTextModule(fs.readFileSync(path.join(base,'configuration.mjs'),'utf8'), { context });
  await source.link(async name => {
    // No browser import map is required, even when the previous CMS tab is open.
    assert.match(name, /^\/runtime\/[a-z-]+\.js$/, 'Unresolved or external module: ' + name);
    const exports = mocks[name];
    assert.ok(exports, `Unexpected import: ${name}`);
    return new vm.SyntheticModule(Object.keys(exports), function () {
      for (const [k,v] of Object.entries(exports)) this.setExport(k,v);
    }, { context });
  });
  await source.evaluate();
  return { app: source.namespace, state, cleanup, context,
    render() { index = refIndex = 0; return source.namespace.default(); } };
}
const plain = value => JSON.parse(JSON.stringify(value));
function transport(responses) {
  const calls = [];
  return { calls, routes: { async fetch(path, options) {
    calls.push({ path, options, body: JSON.parse(options.body) });
    const next = responses.shift();
    assert.ok(next, 'Unexpected route call');
    const status = next.status ?? 200;
    return { status, ok: status >= 200 && status < 300, json: async () => next.body };
  } } };
}
const snapshot = {
  protocol:'ftps', host:'example.test', port:0, username:'demo', password:'***',
  pair_key:'***', ssh_key:'***', known_hosts:'example.test ssh-ed25519 TEST',
  remote_root:'/demo', passive:true, remote_enabled:true, automatic:true, delete_managed:true
};
const pause = async () => {};
const signal = () => new AbortController().signal;

test('native dock registration is argument-free, non-destructive and opens only local preview', async () => {
  const commands = [], opened = [];
  const previous = global.window;
  try {
    global.window = { open: (...args) => { opened.push(args); } };
    const editor = await import(pathToFileURL(path.join(base,'local.mjs')).href);
    // Deliberately omit toolbar, DOM and any other experimental surfaces.
    editor.activate({ editor:{ commands:{ register: v => commands.push(v) } } });
    assert.equal(commands.length, 1);
    const command = commands[0];
    assert.equal(command.id,'staticdeploy.companion.preview');
    assert.equal(command.showInSiteDock,true);
    assert.ok(!command.destructive && !command.args?.length);
    assert.ok(!command.workspaces || command.workspaces.includes('site') || command.workspaces.includes('any'));
    assert.equal(opened.length,0);
    await command.run();
    assert.deepEqual(opened,[['http://127.0.0.1:8787/','_blank','noopener,noreferrer']]);
  } finally { global.window = previous; }
});

test('masked snapshot, draft field whitelist and secure-origin guard', async () => {
  const { app } = await loadApp();
  const draft = app.makeDraft(snapshot);
  assert.equal(draft.password,'***');
  assert.equal(draft.pair_key,'***');
  assert.equal(draft.ssh_key,'***');
  const unexpected = app.makeDraft({ ...snapshot, password:'not-masked', pair_key:'not-masked', ssh_key:'not-masked' });
  assert.equal(unexpected.password,''); assert.equal(unexpected.pair_key,''); assert.equal(unexpected.ssh_key,'');
  const payload = plain(app.testPayload(draft));
  assert.equal(payload.port,0); assert.equal(payload.ssh_key,''); assert.equal(payload.known_hosts,'');
  for (const key of ['automatic','remote_enabled','delete_managed']) assert.ok(!(key in payload));
  const sftp = app.testPayload({ ...draft, protocol:'sftp', port:'22', ssh_key:'draft-key' });
  assert.equal(sftp.ssh_key,'draft-key'); assert.equal(sftp.port,22);
  assert.ok(app.secureOrigin({protocol:'https:',hostname:'site.example'}));
  assert.ok(app.secureOrigin({protocol:'http:',hostname:'127.0.0.1'}));
  assert.ok(!app.secureOrigin({protocol:'http:',hostname:'192.168.1.1'}));
  assert.ok(!app.secureOrigin({protocol:'file:',hostname:'localhost'}));
});

test('connection test polls only existing routes and never persists or deploys', async () => {
  const { app } = await loadApp();
  const t = transport([{body:{id:'test-id',code:'queued'}},{body:{code:'running'}},{body:{code:'ok'}}]);
  const progress = [];
  const draft = { ...app.makeDraft(snapshot), password:'draft-only' };
  assert.equal(await app.runConnectionTest(t.routes,draft,signal(),c=>progress.push(c),{pause}),'ok');
  assert.deepEqual(progress,['queued','running']);
  assert.deepEqual(t.calls.map(c=>c.path),['/test-connection','/test-status','/test-status']);
  assert.equal(t.calls[0].body.password,'draft-only');
  assert.deepEqual(t.calls[1].body,{id:'test-id'});
  for (const {options} of t.calls) {
    assert.equal(options.method,'POST'); assert.equal(options.cache,'no-store');
    assert.equal(options.credentials,'same-origin'); assert.equal(options.redirect,'error');
    assert.equal(options.headers['Content-Type'],'application/json');
  }
  assert.equal(snapshot.password,'***');
});

test('invalid port is rejected locally; host denial, failure, and unknown code fail closed', async () => {
  const { app } = await loadApp();
  const draft = app.makeDraft(snapshot);
  const none = transport([]);
  for (const port of ['-1','65536','1.2','abc','']) {
    assert.equal(await app.runConnectionTest(none.routes,{...draft,port},signal()),'invalid');
  }
  assert.equal(none.calls.length,0);
  for (const [response,expected] of [
    [{status:403},'denied'], [{status:401},'denied'], [{status:500},'error'],
    [{body:{code:'raw secret error'}},'error'], [{body:{code:'constructor'}},'error'],
    [{body:{code:'queued'}},'expired'], [{body:{code:'auth'}},'auth'], [{body:{code:'reenter'}},'reenter']
  ]) {
    const t = transport([response]);
    assert.equal(await app.runConnectionTest(t.routes,draft,signal()),expected);
    assert.equal(t.calls.length,1);
  }
});

test('polling terminates on deadline and abort without further requests', async () => {
  const { app } = await loadApp();
  const draft = app.makeDraft(snapshot);
  const t = transport([{body:{code:'queued',id:'job'}}]);
  let clock = 0;
  assert.equal(await app.runConnectionTest(t.routes,draft,signal(),()=>{}, {
    pause: async () => { clock = 91000; }, now: () => clock
  }),'expired');
  assert.equal(t.calls.length,1);
  const u = transport([{body:{code:'queued',id:'job'}}]);
  const controller = new AbortController();
  await assert.rejects(app.runConnectionTest(u.routes,draft,controller.signal,()=>{}, {
    pause: async () => controller.abort(new Error('cancelled'))
  }),/cancelled/);
  assert.equal(u.calls.length,1);
});

test('admin app renders host components and tests temporary draft values', async () => {
  const t = transport([{body:{code:'ok'}}]);
  const fixture = await loadApp(snapshot,t.routes);
  const walk = function* (node) {
    if (!node || typeof node !== 'object') return;
    yield node;
    for (const child of node.children || []) yield* walk(child);
  };
  let nodes = [...walk(fixture.render())];
  const findLabel = label => nodes.find(x=>x.props.label===label);
  assert.equal(findLabel('Transfer password or SSH key passphrase').props.type,'password');
  assert.equal(findLabel('Transfer password or SSH key passphrase').props.value,'***');
  assert.ok(findLabel('SSH private key (optional)'), 'Saved unused keys can be explicitly cleared');
  findLabel('Transfer protocol').props.onChange('sftp');
  nodes = [...walk(fixture.render())];
  assert.ok(findLabel('Verified SSH known_hosts entry'));
  assert.ok(findLabel('SSH private key (optional)'));
  findLabel('Transfer password or SSH key passphrase').props.onChange('unsaved');
  nodes = [...walk(fixture.render())];
  const button = nodes.find(x=>x.type==='Button' && x.children[0]==='Test connection');
  await button.props.onClick();
  assert.equal(t.calls[0].body.password,'unsaved');
  assert.equal(t.calls[0].body.protocol,'sftp');
  assert.equal(snapshot.password,'***');
  nodes = [...walk(fixture.render())];
  assert.match(nodes.find(x=>x.props.role==='status').children[0],/Connected/);
  nodes.find(x=>x.type==='Button' && x.children[0]==='Reset to saved values').props.onClick();
  nodes = [...walk(fixture.render())];
  assert.equal(findLabel('Transfer password or SSH key passphrase').props.value,'***');
  fixture.cleanup.forEach(fn=>fn());
});

test('save payload sends only changed values and never echoes masked secrets', async () => {
  const { app } = await loadApp();
  const original = app.makeDraft(snapshot);
  const changed = { ...original, remote_enabled:false, poll_seconds:'12', password:'new-password', ssh_key:'' };
  const p = plain(app.savePayload(original, changed));
  assert.equal(Object.keys(p.base).length,18);
  for (const k of ['password','ssh_key','pair_key']) assert.ok(!(k in p.base));
  assert.deepEqual(p.changes,{poll_seconds:12, remote_enabled:false,password:'new-password',ssh_key:''});
  assert.equal(p.confirmUpload,false);
  assert.throws(()=>app.savePayload(original,{...original,poll_seconds:'1'}));
  assert.throws(()=>app.savePayload(original,{...original,settle_seconds:'5.5'}));
  assert.throws(()=>app.savePayload(original,{...original,port:'65536'}));
});

test('save calls only authorized settings route, requires confirmation, remasks secrets', async () => {
  const { app } = await loadApp();
  const baseline = app.makeDraft(snapshot);
  const draft = {...baseline, password:'new-password', settle_seconds:'12'};
  const t = transport([{body:{code:'saved',settings:{settle_seconds:12,password:'SHOULD NOT BE READ'}}}]);
  assert.equal((await app.saveConfiguration(t.routes,baseline,draft,false,signal())).code,'confirm_upload');
  assert.equal(t.calls.length,0);
  const result = await app.saveConfiguration(t.routes,baseline,draft,true,signal());
  assert.equal(result.code,'saved');
  assert.equal(result.draft.password,'***');
  assert.equal(result.draft.settle_seconds,'12');
  assert.equal(t.calls[0].path,'/save-settings');
  assert.deepEqual(t.calls[0].body.changes,{settle_seconds:12,password:'new-password'});
  assert.equal(t.calls[0].body.confirmUpload,true);
  for(const [response,code] of [[{status:403},'denied'],[{body:{code:'conflict'}},'conflict'],[{body:{code:'save_error'}},'save_error']]) {
    const u=transport([response]);
    const result=await app.saveConfiguration(u.routes,baseline,draft,true,signal());
    assert.equal(result.code,code); assert.ok(!result.draft);
  }
});

test('one page tests and saves the same draft; cancel confirmation does not write', async () => {
  const t=transport([{body:{code:'ok'}},{body:{code:'saved',settings:{host:'example.test'}}}]);
  const fixture=await loadApp(snapshot,t.routes);
  const walk=function* (node) { if (!node || typeof node!=='object') return; yield node; for(const c of node.children||[]) yield* walk(c); };
  const nodes=()=>[...walk(fixture.render())];
  const field=label=>nodes().find(x=>x.props.label===label);
  const button=label=>nodes().find(x=>x.type==='Button' && x.children[0]===label);
  assert.ok(field('Automatic export')); assert.ok(field('Include robots.txt'));
  assert.ok(field('Upload after automatic export')); assert.ok(field('Public site origin'));
  assert.ok(button('Save settings').props.disabled);
  field('Transfer password or SSH key passphrase').props.onChange('draft-only');
  await button('Test connection').props.onClick();
  assert.equal(t.calls[0].path,'/test-connection'); assert.equal(t.calls[0].body.password,'draft-only');
  fixture.context.window.confirm=()=>false;
  await button('Save settings').props.onClick(); assert.equal(t.calls.length,1);
  fixture.context.window.confirm=()=>true;
  await button('Save settings').props.onClick(); assert.equal(t.calls.length,2);
  assert.equal(t.calls[1].path,'/save-settings'); assert.equal(t.calls[1].body.changes.password,'draft-only');
  assert.equal(field('Transfer password or SSH key passphrase').props.value,'***');
  assert.ok(button('Save settings').props.disabled);
  assert.match(nodes().find(x=>x.props.role==='status').children[0],/Settings saved/);
  fixture.cleanup.forEach(fn=>fn());
});
