// Resolve the same-origin modules exposed by Instatic without relying on the
// admin document's import map. React and the plugin context stay host-owned.
import { createElement as h, useEffect, useRef, useState } from '/runtime/react.js';
import { usePluginRoutes, usePluginSettings } from '/runtime/host-hooks.js';
import { Button, Card, Heading, Input, Select, Stack, Switch, Text, Textarea } from '/runtime/host-ui.js';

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
  reenter: 'The destination or pairing key changed. Re-enter or explicitly clear saved transfer credentials.',
  busy: 'Another operation is in progress. Try again shortly.',
  queued: 'Waiting for the Docker companion…',
  running: 'Checking login and remote directory…',
  expired: 'No result. Check the pairing key and confirm the updated deploy container is running.',
  denied: 'This action requires the Instatic plugins.configure capability. Check your session and role.',
  error: 'Could not reach the Instatic plugin service. Check your session and plugin version.',
  saved: 'Settings saved.',
  conflict: 'Settings changed elsewhere. Reload this page before saving again.',
  invalid_settings: 'Check the settings, including the origin and numeric limits.',
  confirm_upload: 'Confirm that saving can trigger an automatic upload.',
  save_error: 'Settings could not be saved. Reload the page to verify the current settings.'
};

// Only the documented masked settings snapshot is used in the browser.
// A real saved secret is never expected; fail closed if an unmasked value appears.
export function makeDraft(settings) {
  const text = (key, fallback = '') => typeof settings[key] === 'string' ? settings[key] : fallback;
  const mask = key => settings[key] === '***' ? '***' : '';
  return {
    automatic: settings.automatic !== false,
    poll_seconds: String(settings.poll_seconds ?? 3),
    settle_seconds: String(settings.settle_seconds ?? 6),
    provide_robots: settings.provide_robots !== false,
    robots_rules: text('robots_rules', 'User-agent: *\nAllow: /'),
    provide_sitemap: settings.provide_sitemap !== false,
    provide_favicon: settings.provide_favicon !== false,
    public_origin: text('public_origin', 'http://localhost:3001'),
    remote_enabled: settings.remote_enabled === true,
    delete_managed: settings.delete_managed === true,
    protocol: ['ftps', 'sftp', 'ftp'].includes(settings.protocol) ? settings.protocol : 'ftps',
    host: text('host'), port: String(settings.port ?? 0), username: text('username'),
    password: mask('password'), remote_root: text('remote_root'),
    passive: settings.passive !== false, known_hosts: text('known_hosts'),
    ssh_key: mask('ssh_key'), allow_insecure_ftp: settings.allow_insecure_ftp === true,
    pair_key: mask('pair_key')
  };
}

export function testPayload(draft) {
  // Whitelist the test fields: never include automatic/remote_enabled or deletion settings.
  const port = /^\d+$/.test(draft.port.trim()) ? Number(draft.port) : NaN;
  return {
    protocol: draft.protocol, host: draft.host, port, username: draft.username,
    password: draft.password, remote_root: draft.remote_root, passive: draft.passive,
    allow_insecure_ftp: draft.allow_insecure_ftp, pair_key: draft.pair_key,
    known_hosts: draft.protocol === 'sftp' ? draft.known_hosts : '',
    ssh_key: draft.protocol === 'sftp' ? draft.ssh_key : ''
  };
}

export function secureOrigin(location) {
  return location.protocol === 'https:' || (location.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    function abort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', abort, { once: true });
  });
}

async function request(routes, path, data, signal) {
  if (signal.aborted) throw signal.reason;
  const response = await routes.fetch(path, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
  });
  if ([401, 403].includes(response.status)) return { code: 'denied' };
  if (!response.ok) return { code: 'error' };
  const value = await response.json();
  return value && Object.hasOwn(outcomes, value.code) ? value : { code: 'error' };
}

// Testing never calls the settings-write route or starts a deployment.
export async function runConnectionTest(routes, draft, signal, onProgress = () => {},
  { pause = wait, now = Date.now } = {}) {
  let target = testPayload(draft);
  if (!Number.isInteger(target.port) || target.port < 0 || target.port > 65535) return 'invalid';
  let result = await request(routes, '/test-connection', target, signal);
  target = null;
  const id = result.id;
  const deadline = now() + 90000;
  while (result.code === 'queued' || result.code === 'running') {
    if (typeof id !== 'string' || !id || now() >= deadline) return 'expired';
    onProgress(result.code);
    await pause(1100, signal);
    if (now() >= deadline) return 'expired';
    result = await request(routes, '/test-status', { id }, signal);
  }
  return result.code;
}

// Save only changed values. Do not send saved secrets or the mask back to the
// host; unchanged secret fields are omitted, and explicit clearing is distinct.
const secretKeys = ['password', 'ssh_key', 'pair_key'];
const numberKeys = ['port', 'poll_seconds', 'settle_seconds'];
export function savePayload(baseline, draft, confirmUpload = false) {
  const base = {}, changes = {};
  const convert = (key, value) => numberKeys.includes(key)
    ? (/^\d+$/.test(value.trim()) ? Number(value) : NaN) : value;
  for (const key of Object.keys(baseline)) {
    if (!secretKeys.includes(key)) base[key] = convert(key, baseline[key]);
    if (draft[key] !== baseline[key]) {
      changes[key] = convert(key, draft[key]);
      if (secretKeys.includes(key) && changes[key] === '***') throw new Error('mask');
    }
  }
  for (const [key, min, max] of [['poll_seconds',2,86400],['settle_seconds',5,86400],['port',0,65535]]) {
    const value = convert(key, draft[key]);
    if (!Number.isInteger(value) || value < min || value > max) throw new Error('number');
  }
  return { base, changes, confirmUpload };
}

export async function saveConfiguration(routes, baseline, draft, confirmed, signal) {
  let payload;
  try { payload = savePayload(baseline, draft, confirmed); }
  catch { return { code: 'invalid_settings' }; }
  if (!Object.keys(payload.changes).length) return { code: 'saved', draft: baseline };
  if (draft.automatic && draft.remote_enabled && !confirmed) return { code: 'confirm_upload' };
  const result = await request(routes, '/save-settings', payload, signal);
  if (result.code !== 'saved') return { code: result.code };
  // Use only known non-secret values from the reply. Never retain newly entered
  // credentials after a successful save, and never read secrets from a reply.
  const snapshot = { ...draft };
  for (const key of Object.keys(baseline)) {
    if (!secretKeys.includes(key) && Object.hasOwn(result.settings ?? {}, key)) snapshot[key] = result.settings[key];
  }
  for (const key of secretKeys) snapshot[key] = draft[key] ? '***' : '';
  return { code: 'saved', draft: makeDraft(snapshot) };
}

function Configuration() {
  const saved = usePluginSettings();
  const routes = usePluginRoutes();
  const [baseline, setBaseline] = useState(() => makeDraft(saved));
  const [draft, setDraft] = useState(() => makeDraft(saved));
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('Edit settings, test the connection, then save the same values.');
  const active = useRef(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  const dirty = Object.keys(baseline).some(key => draft[key] !== baseline[key]);

  function update(key, value) {
    if (active.current) return;
    setDraft(old => ({ ...old, [key]: value }));
    setStatus('Unsaved changes. Test the connection or save settings.');
  }
  function input(key, label, options = {}) {
    return h(Input, { key, label, disabled: !!busy, value: draft[key],
      onChange: value => update(key, value), ...options });
  }
  function area(key, label, options = {}) {
    return h(Textarea, { key, label, disabled: !!busy, value: draft[key], rows: 4,
      onChange: value => update(key, value), ...options });
  }
  function toggle(key, label, description) {
    return h(Switch, { key, label, description, disabled: !!busy, checked: draft[key], onChange: value => update(key, value) });
  }
  async function perform(kind, work) {
    if (active.current) return;
    if (!secureOrigin(window.location)) {
      setStatus('Open Instatic on localhost or HTTPS before sending credentials.'); return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(kind);
    try { await work(controller.signal); }
    catch { if (!controller.signal.aborted) setStatus(kind === 'save' ? outcomes.save_error : outcomes.error); }
    finally {
      if (active.current === controller) {
        active.current = null;
        setBusy('');
      }
    }
  }
  async function test() {
    await perform('test', async signal => {
      setStatus('Checking connection settings…');
      const code = await runConnectionTest(routes, draft, signal,
        code => { if (!signal.aborted) setStatus(outcomes[code]); });
      if (!signal.aborted) setStatus(outcomes[code] || outcomes.error);
    });
  }
  async function save() {
    if (!dirty || active.current) return;
    if (!secureOrigin(window.location)) { setStatus('Open Instatic on localhost or HTTPS before saving credentials.'); return; }
    const upload = draft.automatic && draft.remote_enabled;
    if (upload && !window.confirm('Saving these settings can immediately upload and overwrite files on the remote server.' +
      (draft.delete_managed ? ' Previously managed files may also be deleted.' : '') + ' Continue?')) return;
    await perform('save', async signal => {
      setStatus('Saving settings…');
      const result = await saveConfiguration(routes, baseline, draft, upload, signal);
      if (signal.aborted) return;
      if (result.code === 'saved') { setBaseline(result.draft); setDraft(result.draft); }
      setStatus(outcomes[result.code] || outcomes.save_error);
    });
  }
  const masked = '*** means keep/use the saved secret. Enter a replacement, or clear the field to remove it on save.';
  return h('div', { style: { maxWidth: 760, margin: '0 auto', padding: 16 } },
    h(Stack, { gap: 16 },
      h(Heading, { level: 2 }, 'Static Deploy'),
      h(Text, null, 'Configure published-site exports and optional remote uploads. The private Docker companion performs all transfers.'),
      h(Card, null, h(Stack, { gap: 12 },
        h(Heading, { level: 3 }, 'Static export'),
        toggle('automatic', 'Automatic export', 'Export the published site when it changes.'),
        input('public_origin', 'Public site origin', { type: 'url', description: 'Production origin without a path.' }),
        input('poll_seconds', 'Check for published changes (seconds)', { type: 'number', description: '2–86400 seconds' }),
        input('settle_seconds', 'Wait after the last change (seconds)', { type: 'number', description: '5–86400 seconds' }),
        toggle('provide_robots', 'Include robots.txt'),
        area('robots_rules', 'Fallback robots.txt rules', { description: 'Used only if the CMS does not provide a valid file.' }),
        toggle('provide_sitemap', 'Include sitemap.xml'),
        toggle('provide_favicon', 'Include favicon.ico'))),
      h(Card, null, h(Stack, { gap: 12 },
        h(Heading, { level: 3 }, 'Hosting and credentials'),
        h(Text, null, 'Test login and directory access without saving, uploading or deleting files. Write access is not tested.'),
        h(Select, { label: 'Transfer protocol', value: draft.protocol, disabled: !!busy,
          onChange: value => update('protocol', value), options: [
            { label: 'Explicit FTPS (TLS)', value: 'ftps' }, { label: 'SFTP (SSH)', value: 'sftp' },
            { label: 'FTP (unencrypted)', value: 'ftp' }
          ] }),
        input('host', 'Server hostname', { placeholder: 'ftp.example.com' }),
        input('port', 'Server port', { type: 'number', description: '0 = default protocol port' }),
        input('username', 'Username'),
        input('password', 'Transfer password or SSH key passphrase', { type: 'password', description: masked }),
        input('remote_root', 'Existing remote directory', { placeholder: '/html' }),
        draft.protocol !== 'sftp' && toggle('passive', 'Passive FTP / FTPS'),
        draft.protocol === 'ftp' && toggle('allow_insecure_ftp', 'Allow unencrypted FTP', 'Credentials travel in clear text.'),
        draft.protocol === 'sftp' && area('known_hosts', 'Verified SSH known_hosts entry'),
        (draft.protocol === 'sftp' || !!draft.ssh_key || !!baseline.ssh_key) && area('ssh_key', 'SSH private key (optional)', { description: masked + ' New keys are visible while entered. Clear unused keys when changing destinations.' }),
        input('pair_key', 'Companion pairing key', { type: 'password', description: masked }))),
      h(Card, null, h(Stack, { gap: 12 },
        h(Heading, { level: 3 }, 'Deployment safety'),
        toggle('remote_enabled', 'Upload after automatic export', 'Enable only after testing the staging target.'),
        toggle('delete_managed', 'Delete previously managed files removed from the site', 'Leave disabled unless required.'),
        h(Text, null, draft.automatic && draft.remote_enabled
          ? 'Saving can immediately trigger a remote upload. A confirmation is required.'
          : 'Automatic remote uploads are disabled by these draft settings. Previously scheduled activity is independent until the changes are saved.'),
        h(Stack, { direction: 'row', gap: 8, wrap: true },
          h(Button, { disabled: !!busy, onClick: test }, busy === 'test' ? 'Testing…' : 'Test connection'),
          h(Button, { variant: 'primary', disabled: !!busy || !dirty, onClick: save }, busy === 'save' ? 'Saving…' : 'Save settings'),
          h(Button, { disabled: !!busy || !dirty, onClick: () => { if (!active.current) { setDraft({ ...baseline }); setStatus('Reset to saved values.'); } } }, 'Reset to saved values')))),
      h('div', { role: 'status', 'aria-live': 'polite' }, status)
    ));
}

export default Configuration;
