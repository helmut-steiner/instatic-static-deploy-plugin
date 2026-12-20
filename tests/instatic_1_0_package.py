"""Validate the dependency-free local package (not the Instatic host validator)."""
from pathlib import Path
import json
import subprocess
import sys
import zipfile

repo = Path(__file__).resolve().parents[1]
subprocess.run([sys.executable, str(repo / 'plugin' / 'build_local.py')], check=True)
archive = repo.parent / 'static-deploy-local.zip'
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    assert set(z.namelist()) == {'plugin.json', 'editor/index.js', 'server/index.js', 'admin/configuration-runtime.js'}
    m = json.loads(z.read('plugin.json'))
    assert (m['id'], m['version'], m['apiVersion'], m['minHostVersion']) == (
        'staticdeploy.companion', '0.5.0', 1, '1.0.0')
    assert set(m['permissions']) == {'editor.code', 'editor.commands', 'admin.navigation', 'cms.routes', 'cms.routes.public'}
    assert 'networkAllowedHosts' not in m
    assert m['entrypoints'] == {'editor': 'editor/index.js', 'server': 'server/index.js'}
    assert m['adminPages'][0]['content'] == {'kind': 'app', 'heading': 'Static Deploy', 'entry': 'admin/configuration-runtime.js'}
    settings = {s['id']: s for s in m['settings']}
    assert set(settings) == {'automatic', 'poll_seconds', 'settle_seconds', 'provide_robots', 'robots_rules',
        'provide_sitemap', 'provide_favicon', 'public_origin', 'remote_enabled', 'protocol', 'host', 'port',
        'username', 'password', 'remote_root', 'passive', 'known_hosts', 'ssh_key', 'allow_insecure_ftp',
        'delete_managed', 'pair_key'}
    assert {k for k,s in settings.items() if s.get('secret')} == {'password', 'ssh_key', 'pair_key'}
    assert not settings['remote_enabled']['default'] and not settings['allow_insecure_ftp']['default']
    assert not settings['delete_managed']['default']
    license_header = '/*\n' + (repo / 'LICENSE').read_text(encoding='utf8') + '*/\n'
    for target, source in [('editor/index.js','local.mjs'),('server/index.js','local-server.js'),
                           ('admin/configuration-runtime.js','configuration.mjs')]:
        assert z.read(target).decode() == license_header + (repo / 'plugin' / source).read_text(encoding='utf8')
    editor = z.read('editor/index.js').decode()
    assert 'showInSiteDock: true' in editor and 'toolbar.addButton' not in editor
    assert 'MutationObserver' not in editor
    app = z.read(m['adminPages'][0]['content']['entry']).decode()
    assert 'MutationObserver' not in app
    assert '@instatic' not in app
    assert 'export default Configuration;' in app
    imports = [line.rsplit(' from ', 1)[-1].strip("';") for line in app.splitlines() if line.startswith('import ')]
    assert sorted(imports) == ['/runtime/host-hooks.js', '/runtime/host-ui.js', '/runtime/react.js']
print('Local package: ZIP integrity, manifest, 21 settings, grants, entrypoints, license and source payloads passed.')
