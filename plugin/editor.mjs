// Optional unsandboxed editor integration. No token is exposed to the browser.
export function activate(api) {
  const id = 'staticdeploy.companion.deploy';
  api.editor.commands.register({
    id,
    label: 'Deploy static website',
    iconName: 'upload',
    run: async () => {
      if (!window.confirm('Queue deployment of the last published website? Draft changes will not be published.')) return;
      try {
        const r = await fetch('/admin/api/cms/plugins/staticdeploy.companion/runtime/deploy', {
          method: 'POST', credentials: 'same-origin',
          headers: {'Content-Type':'application/json'}, body:'{}', redirect:'error'
        });
        if (!r.ok) throw new Error('HTTP '+r.status);
        const result = await r.json();
        if (result.ok !== true || result.data?.status !== 'queued') throw new Error(result.error || 'Unexpected response');
        window.alert('Static deployment queued. Check the companion logs for completion.');
      } catch (e) { window.alert('Deployment could not be queued: '+String(e.message || e)); }
    }
  });
  api.editor.toolbar.addButton({id:'staticdeploy.companion.deploy-button', label:'Deploy static site', command:id});
}
