(() => {
  function activate(api) {
    api.cms.routes.public.get('/export-settings', ({req}) => {
      const read = (key, fallback) => api.cms.settings.get(key) ?? fallback;
      const extras = [];
      if (read('provide_robots', true) === true) extras.push('/robots.txt');
      if (read('provide_sitemap', true) === true) extras.push('/sitemap.xml');
      if (read('provide_favicon', true) === true) extras.push('/favicon.ico');
      const data = {
        automatic: read('automatic', true),
        poll_seconds: read('poll_seconds', 3),
        settle_seconds: read('settle_seconds', 6),
        robots_rules: read('robots_rules','User-agent: *\nAllow: /'),
        extra_public_files: extras
      };
      const token = read('pair_key','');
      const supplied = req.headers.get('x-companion-key') || '';
      let diff = token.length ^ supplied.length;
      for (let i=0;i<64;i++) diff |= token.charCodeAt(i) ^ supplied.charCodeAt(i);
      const paired = token.length === 64 && diff === 0;
      data.paired = paired;
      data.public_origin = read('public_origin','http://localhost:3001');
      data.remote_enabled = read('remote_enabled',false) === true;
      if (paired && data.remote_enabled && data.automatic) {
        data.remote = {};
        for (const k of ['protocol','host','port','username','password','remote_root','passive','known_hosts','ssh_key','allow_insecure_ftp','delete_managed']) {
          data.remote[k] = read(k, k==='passive' ? true : k==='port' ? 0 : k==='protocol' ? 'ftps' : '');
        }
      }
      return {__response:true,status:200,headers:{'content-type':'application/json','cache-control':'private, no-store','vary':'X-Companion-Key'},body:JSON.stringify(data)};
    });
  }
  globalThis.__plugin_exports = {activate};
})();
