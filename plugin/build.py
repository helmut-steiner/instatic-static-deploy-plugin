#!/usr/bin/env python3
import argparse, json, re, zipfile
from pathlib import Path
from urllib.parse import urlsplit
import ipaddress

p=argparse.ArgumentParser(description='Build optional Instatic deployment webhook plugin for a public HTTPS reverse proxy.')
p.add_argument('origin',help='e.g. https://deploy.example.com (public HTTPS DNS name, no path)')
p.add_argument('--editor-button', action='store_true', help='Add optional editor button (requires unsandboxed editor.code permission)')
p.add_argument('--output',default='instatic-deploy-plugin.zip')
a=p.parse_args(); u=urlsplit(a.origin)
if u.scheme!='https' or not u.hostname or u.port not in (443,None) or u.username or u.password or u.path not in ('','/') or u.query or u.fragment or '.' not in u.hostname or not re.fullmatch(r'[a-z0-9.-]+',u.hostname) or u.hostname.endswith(('.localhost','.local','.internal')):
    p.error('Use a public HTTPS DNS hostname on port 443, with no path or credentials')
try: ipaddress.ip_address(u.hostname)
except ValueError: pass
else: p.error('IP literals are not accepted')
manifest={
 'id':'staticdeploy.companion','name':'Static Deploy Companion','version':'0.1.0','apiVersion':1,
 'description':'Queues an FTP/SFTP deployment via a dedicated HTTPS companion; no FTP secrets in the CMS.',
 'permissions':['cms.hooks','cms.routes','network.outbound'],
 'entrypoints':{'server':'server/index.js'},'networkAllowedHosts':[u.hostname],
 'settings':[{'id':'apiToken','type':'password','label':'Companion API token','secret':True},
             {'id':'automatic','type':'toggle','label':'Send publish notifications','default':False}]
}
if a.editor_button:
    manifest['permissions'] += ['editor.code','editor.commands','editor.toolbar']
    manifest['entrypoints']['editor'] = 'editor/index.js'
license_header = '/*\n' + (Path(__file__).resolve().parents[1] / 'LICENSE').read_text(encoding='utf-8') + '*/\n'
js=license_header + Path(__file__).with_name('server.js').read_text().replace('__ORIGIN__',json.dumps('https://'+u.hostname))
with zipfile.ZipFile(a.output,'w',zipfile.ZIP_DEFLATED) as z:
    z.writestr('plugin.json',json.dumps(manifest,indent=2)); z.writestr('server/index.js',js)
    if a.editor_button: z.writestr('editor/index.js', license_header + Path(__file__).with_name('editor.mjs').read_text(encoding='utf-8'))
print(a.output)
