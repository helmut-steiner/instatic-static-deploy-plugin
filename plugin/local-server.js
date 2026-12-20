(() => {
  function activate(api) {
    // Tests have no dependency on automatic export or remote upload.
    // A single short-lived job lives in this plugin VM, never in CMS settings.
    let job = null;
    const secretMatches = (a,b) => {
      if (typeof a!=='string' || typeof b!=='string' || a.length!==64 || b.length!==64) return false;
      let diff=0;
      for (let i=0;i<64;i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
      return diff===0;
    };
    const codes = ['ok','auth','directory','invalid','insecure','sftp_missing','host_key','tls','timeout','connect'];
    const readSetting = (key, fallback='') => api.cms.settings.get(key) ?? fallback;
    // The configuration page sends only changed values. Every non-secret
    // field has a baseline, to avoid overwriting newer configuration. Never
    // send decrypted settings or exception text in an admin route response.
    const defaults = {
      automatic:true, poll_seconds:3, settle_seconds:6, provide_robots:true,
      robots_rules:'User-agent: *\nAllow: /', provide_sitemap:true, provide_favicon:true,
      public_origin:'http://localhost:3001', remote_enabled:false, protocol:'ftps',
      host:'', port:0, username:'', remote_root:'', passive:true, known_hosts:'',
      allow_insecure_ftp:false, delete_managed:false
    };
    const plainKeys=Object.keys(defaults);
    const secretKeys=['password','ssh_key','pair_key'];
    const isRecord = value => value !== null && typeof value==='object' && !Array.isArray(value);
    const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
    const identityKeys=['host','port','username','protocol','known_hosts'];
    let saving=false;
    api.cms.routes.post('/save-settings','plugins.configure',async ({body}) => {
      if (saving) return {code:'busy'};
      if (!isRecord(body) || !isRecord(body.base) || !isRecord(body.changes)) return {code:'invalid_settings'};
      if (Object.keys(body.base).length!==plainKeys.length || !plainKeys.every(k=>own(body.base,k))
          || Object.keys(body.changes).some(k=>!plainKeys.includes(k) && !secretKeys.includes(k))) return {code:'invalid_settings'};
      const current=api.cms.settings.getAll();
      const next={};
      for (const k of plainKeys) {
        const value=current[k] ?? defaults[k];
        if (body.base[k]!==value) return {code:'conflict'};
        next[k]=value;
      }
      for (const [k,v] of Object.entries(body.changes)) {
        if (secretKeys.includes(k)) {
          if (typeof v!=='string' || v==='***' || v.length>(k==='ssh_key'?32768:k==='password'?4096:64)) return {code:'invalid_settings'};
          next[k]=v;
        } else {
          if (typeof v!==typeof defaults[k]) return {code:'invalid_settings'};
          next[k]=v;
        }
      }
      for (const [k,min,max] of [['poll_seconds',2,86400],['settle_seconds',5,86400],['port',0,65535]]) {
        if (!Number.isInteger(next[k]) || next[k]<min || next[k]>max) return {code:'invalid_settings'};
      }
      if (!['ftp','ftps','sftp'].includes(next.protocol)
          || !/^https?:\/\/[^\s/?#@]+\/?$/.test(next.public_origin)
          || next.host.length>253 || next.username.length>512 || next.remote_root.length>2048
          || next.known_hosts.length>32768 || next.robots_rules.length>65536) return {code:'invalid_settings'};
      // Omitted secrets stay omitted on replace: the host retains the existing
      // encrypted rows. Explicit empty strings clear them. Check destination
      // changes before allowing stored transfer credentials to be reused.
      const effective=k=>own(next,k)?next[k]:(current[k] ?? '');
      const pair=effective('pair_key');
      if (pair && !/^[a-f0-9]{64}$/.test(pair)) return {code:'pair'};
      const destinationChanged=identityKeys.some(k=>next[k]!==body.base[k])
        || (own(next,'pair_key') && pair!==(current.pair_key ?? ''));
      if (destinationChanged && ['password','ssh_key'].some(k=>current[k] && !own(next,k))) return {code:'reenter'};
      if (next.remote_enabled) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(next.host) || !next.username.trim()
            || !/^\/[^/]/.test(next.remote_root) || next.remote_root.endsWith('/')
            || next.remote_root.split('/').some(part=>part==='.' || part==='..')) return {code:'invalid'};
        if (!/^[a-f0-9]{64}$/.test(pair)) return {code:'pair'};
        if (next.protocol==='ftp' && !next.allow_insecure_ftp) return {code:'insecure'};
        if (next.protocol==='sftp' && !next.known_hosts.trim()) return {code:'host_key'};
        if (!effective('password') && !(next.protocol==='sftp' && effective('ssh_key'))) return {code:'credentials'};
      }
      // A settings change can trigger a real upload (including managed deletion).
      // Require acknowledgment on the server as well as in the browser.
      if (next.automatic && next.remote_enabled && body.confirmUpload!==true) return {code:'confirm_upload'};
      saving=true;
      try {
        await api.cms.settings.replace(next);
        const saved=api.cms.settings.getAll();
        return {code:'saved',settings:Object.fromEntries(plainKeys.map(k=>[k,saved[k] ?? defaults[k]]))};
      } catch {
        return {code:'save_error'};
      } finally { saving=false; }
    });
    function expire() {
      if (job && Date.now() >= job.deadline) job=null;
    }
    api.cms.routes.post('/test-connection','plugins.configure',({body}) => {
      expire();
      if (job && (job.code==='queued' || job.code==='running')) return {code:'busy'};
      if (!body || typeof body!=='object') return {code:'invalid'};
      const text = k => typeof body[k]==='string' ? body[k] : '';
      const protocol=text('protocol');
      const host=text('host').trim();
      const username=text('username');
      const remote_root=text('remote_root').trim();
      const port=body.port;
      if (!['ftp','ftps','sftp'].includes(protocol) || !/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(host)
        || !username.trim() || !Number.isInteger(port) || port<0 || port>65535
        || !/^\/[^/]/.test(remote_root) || remote_root.endsWith('/')) return {code:'invalid'};
      if (protocol==='ftp' && body.allow_insecure_ftp!==true) return {code:'insecure'};
      const ssh=protocol==='sftp';
      const known_hosts=ssh ? text('known_hosts').trim() : '';
      if (ssh && !known_hosts) return {code:'host_key'};
      const pair=text('pair_key')==='***' ? readSetting('pair_key') : text('pair_key').trim();
      if (!/^[a-f0-9]{64}$/.test(pair)) return {code:'pair'};
      let password=text('password');
      let ssh_key=ssh ? text('ssh_key') : '';
      if (password==='***' || ssh_key==='***') {
        // Never reuse a stored credential with another destination or pairing key.
        if (host!==readSetting('host') || username!==readSetting('username')
          || protocol!==readSetting('protocol','ftps') || port!==Number(readSetting('port',0))
          || (ssh && known_hosts!==readSetting('known_hosts').trim())
          || !secretMatches(pair,readSetting('pair_key'))) return {code:'reenter'};
        if (password==='***') password=readSetting('password');
        if (ssh_key==='***') ssh_key=readSetting('ssh_key');
      }
      if (!password && !ssh_key) return {code:'credentials'};
      if (password.length>4096 || ssh_key.length>32768 || known_hosts.length>32768
        || host.length>253 || username.length>512 || remote_root.length>2048) return {code:'invalid'};
      const id=crypto.randomUUID();
      job={id,pair,deadline:Date.now()+25000,code:'queued',
        target:{protocol,host,port,username,password,ssh_key,known_hosts,remote_root,
          passive:body.passive===true,allow_insecure_ftp:body.allow_insecure_ftp===true}};
      setTimeout(expire,25100);
      return {id,code:'queued'};
    });
    api.cms.routes.post('/test-status','plugins.configure',({body}) => {
      expire();
      return {code:job && job.id===body?.id ? job.code : 'expired'};
    });
    api.cms.routes.public.post('/test-result',({req,body}) => {
      expire();
      if (job && job.code==='running' && body?.id===job.id
        && secretMatches(job.pair,req.headers.get('x-companion-key')) && codes.includes(body.code)) {
        job={id:job.id,deadline:Date.now()+15000,code:body.code};
        return {ok:true};
      }
      return {ok:false};
    });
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
      const paired=secretMatches(token,supplied);
      expire();
      if (job && job.code==='queued' && req.headers.get('x-accept-connection-test')==='1'
          && secretMatches(job.pair,supplied)) {
        data.test_job={id:job.id,target:job.target};
        job={id:job.id,pair:job.pair,code:'running',deadline:Date.now()+60000};
        setTimeout(expire,60100);
      }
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
