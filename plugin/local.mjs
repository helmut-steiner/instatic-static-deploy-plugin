export function activate(api) {
  const id = 'staticdeploy.companion.preview';
  api.editor.commands.register({
    id, label: 'Open local static preview', iconName: 'external-link',
    run: () => { window.open('http://127.0.0.1:8787/', '_blank', 'noopener,noreferrer'); }
  });
  api.editor.toolbar.addButton({id:'staticdeploy.companion.preview-button',label:'Static preview',command:id});
  if (typeof document === 'undefined') return;
  observer?.disconnect();
  observer = new MutationObserver(stylePreview);
  observer.observe(document.querySelector('[aria-label="Editor toolbar"]') || document.body,
                   {childList:true,subtree:true});
  stylePreview();
  settingsObserver?.disconnect();
  settingsObserver=new MutationObserver(mountTest);
  settingsObserver.observe(document.body,{childList:true,subtree:true});
  mountTest();
}

// Instatic 0.0.22 renders plugin commands as text buttons. Reuse its native
// ghost button classes where available, keeping the text fallback on other versions.
function stylePreview() {
  const toolbar = document.querySelector('[aria-label="Editor toolbar"]');
  if (!toolbar) return;
  const native = toolbar.querySelector('button[aria-label="Open settings"]');
  if (!native || !native.className.includes('iconOnly')) return;
  for (const button of toolbar.querySelectorAll('button')) {
    if (button.dataset.staticPreview || !button.className.includes('pluginButton') ||
        button.textContent.trim() !== 'Static preview') continue;
    const label = button.querySelector('span');
    if (!label) continue;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox','0 0 16 16');
    svg.setAttribute('width','16');
    svg.setAttribute('height','16');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('fill','currentColor');
    path.setAttribute('fill-rule','evenodd');
    path.setAttribute('d','M1 2h14v10H9v1h3v2H4v-2h3v-1H1z M3 4v6h10V4z M6 5l5 2-5 2z');
    svg.append(path);
    button.dataset.staticPreview = 'true';
    button.className = [...native.classList].filter(c=>!c.includes('iconOnly')).join(' ');
    button.style.whiteSpace = 'nowrap';
    button.style.gap = '6px';
    button.title = 'Open local static preview';
    button.setAttribute('aria-label','Static preview');
    label.hidden = false;
    button.prepend(svg);
  }
}
let observer,settingsObserver;
export function deactivate() {
  observer?.disconnect();
  settingsObserver?.disconnect();
  document.querySelector('[data-connection-test]')?.remove();
  document.getElementById('staticdeploy-test-status')?.remove();
}
const outcomes = {
  ok: 'Connected. Login and directory access verified. Write access was not tested.',
  invalid: 'Check the hostname, port, username and absolute remote directory, e.g. /html.',
  insecure: 'Choose FTPS or SFTP, or explicitly allow unencrypted FTP.',
  auth: 'Login failed. Check your username, password or SSH key.',
  credentials: 'Enter a transfer password or an SSH private key.',
  directory: 'Login succeeded, but the remote directory is missing or inaccessible.',
  host_key: 'Check the verified SFTP known_hosts entry for this host and port.',
  sftp_missing: 'SFTP requires Paramiko. Rebuild the deploy container with the companion Dockerfile.',
  tls: 'FTPS negotiation failed. Check the certificate, hostname and explicit TLS support.',
  connect: 'Connection failed. Check the server address, port and protocol.',
  timeout: 'The server did not respond in time.',
  pair: 'Enter the 64-character companion pairing key from static-output/pairing-key.txt.',
  reenter: 'The destination or pairing key changed. Re-enter your transfer credentials before testing.',
  busy: 'Another connection test is in progress. Try again shortly.',
  queued: 'Waiting for the Docker companion…',
  running: 'Checking login and remote directory…',
  expired: 'No result. Check the pairing key and confirm the updated deploy container is running.',
  error: 'Could not reach the Instatic test service. Check your session and plugin version.'
};

function readTarget(dialog) {
  const labels = [...dialog.querySelectorAll('label')];
  function field(name) {
    const label = labels.find(l=>l.textContent.trim()===name);
    const input = label && document.getElementById(label.htmlFor + (name==='Transfer protocol' ? '-native' : ''));
    if (!input || !dialog.contains(input)) throw new Error('Missing input');
    return input.value;
  }
  function toggle(name) {
    const label = labels.find(l=>l.querySelector('span > span')?.textContent.trim()===name);
    const control = label?.querySelector('button[role="switch"]');
    if (!control) throw new Error('Missing switch');
    return control.getAttribute('aria-checked')==='true';
  }
  const protocol=field('Transfer protocol');
  return {
    protocol, host:field('Server hostname'), port:Number(field('Server port')),
    username:field('Username'), password:field('Transfer password or SSH key passphrase'),
    remote_root:field('Existing remote directory'), passive:toggle('Passive FTP / FTPS'),
    allow_insecure_ftp:toggle('Allow unencrypted FTP'), pair_key:field('Companion pairing key'),
    known_hosts:protocol==='sftp' ? field('Verified SSH known_hosts entry (SFTP)') : '',
    ssh_key:protocol==='sftp' ? field('SSH private key (optional, SFTP)') : ''
  };
}

async function testRequest(action, data) {
  const response=await fetch('/admin/api/cms/plugins/staticdeploy.companion/runtime/'+action, {
    method:'POST', credentials:'same-origin', cache:'no-store', redirect:'error',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

// Instatic 0.0.22 has no declarative settings action field. Match only our dialog.
function mountTest() {
  const dialog=document.querySelector('[data-ui-dialog="true"][role="dialog"]');
  if (!dialog || dialog.querySelector('[data-connection-test]') ||
      dialog.querySelector('header h2')?.textContent.trim()!=='Static Deploy Companion' ||
      dialog.querySelector('header p')?.textContent.trim()!=='Plugin settings') return;
  const footer=dialog.querySelector(':scope > footer');
  const cancel=footer?.querySelector('button');
  if (!cancel || !footer.textContent.includes('Save settings') ||
      ![...dialog.querySelectorAll('label')].some(l=>l.textContent.trim()==='Companion pairing key')) return;

  const button=document.createElement('button');
  button.type='button';
  button.className=cancel.className;
  button.textContent='Test connection';
  button.dataset.connectionTest='true';
  button.style.marginInlineEnd='auto';
  const info=document.createElement('div');
  info.setAttribute('role','status');
  info.setAttribute('aria-live','polite');
  info.id='staticdeploy-test-status';
  info.style.cssText='flex:1 0 100%;font-size:12px;line-height:1.45;overflow-wrap:anywhere;text-align:left';
  const hint='Tests the current fields without saving settings or uploading files.';
  info.textContent=hint;
  button.setAttribute('aria-describedby',info.id);
  footer.style.flexWrap='wrap';
  footer.prepend(info,button);

  let revision=0;
  const edited=()=>{revision++; if (!button.disabled && info.textContent!==hint) info.textContent=hint;};
  dialog.addEventListener('input',edited);
  dialog.addEventListener('change',edited);
  dialog.addEventListener('click',e=>{ if (e.target.closest('[role="switch"]')) edited(); });
  button.addEventListener('click',async ()=>{
    if (button.disabled || cancel.disabled) return;
    if (location.protocol!=='https:' && !['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
      info.textContent='Open Instatic on localhost or HTTPS before testing credentials.';
      return;
    }
    const start=revision;
    button.disabled=true;
    button.textContent='Testing…';
    info.textContent='Checking connection settings…';
    try {
      let target;
      try { target=readTarget(dialog); }
      catch { info.textContent='Unable to read the connection fields. Reload Instatic and reopen Settings.'; return; }
      let result=await testRequest('test-connection',target);
      target=null;
      const id=result.id;
      const deadline=Date.now()+90000;
      while (result.code==='queued' || result.code==='running') {
        if (!id || Date.now()>deadline) {result={code:'expired'};break;}
        info.textContent=outcomes[result.code];
        await new Promise(resolve=>setTimeout(resolve,1100));
        if (!button.isConnected) return;
        result=await testRequest('test-status',{id});
      }
      info.textContent=(start!==revision ? 'Earlier values. ' : '')+(outcomes[result.code] || outcomes.error);
    } catch { info.textContent=outcomes.error; }
    finally {button.disabled=false; button.textContent='Test connection';}
  });
}
