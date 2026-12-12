(() => {
  const origin = __ORIGIN__;
  function activate(api) {
    async function call(path, method) {
      const token = api.cms.settings.get('apiToken');
      if (typeof token !== 'string' || token.length < 32) return {ok:false, error:'Configure companion API token'};
      try {
        const result = await fetch(origin + path, {method, headers:{Authorization:'Bearer '+token}, redirect:'error'});
        if (!result.ok) return {ok:false, error:'Companion HTTP '+result.status};
        return {ok:true, data:await result.json()};
      } catch (_) { return {ok:false,error:'Companion unreachable or blocked by network policy'}; }
    }
    api.cms.routes.post('/deploy','plugins.configure',() => call('/deploy','POST'));
    api.cms.routes.get('/status','plugins.configure',() => call('/status','GET'));
    api.cms.hooks.on('publish.after',async () => {
      if (api.cms.settings.get('automatic') !== true) return;
      const r = await call('/deploy','POST');
      if (!r.ok) api.plugin.log('Static deployment notification failed: '+r.error);
    });
  }
  globalThis.__plugin_exports = {activate};
})();
