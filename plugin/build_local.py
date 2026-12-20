from pathlib import Path
import json,zipfile
base=Path(__file__).parent
manifest=dict(id='staticdeploy.companion',name='Static Deploy Companion',version='0.5.0',apiVersion=1,minHostVersion='1.0.0',
 description='Configure local exports and hosting in one page, test connections and open the static preview from the Site dock.',
 permissions=['editor.code','editor.commands','admin.navigation','cms.routes','cms.routes.public'],
 entrypoints={'editor':'editor/index.js','server':'server/index.js'},
 adminPages=[dict(id='configuration',title='Static Deploy',navLabel='Static Deploy',
                  content=dict(kind='app',heading='Static Deploy',entry='admin/configuration-runtime.js'))],
 settings=[
  dict(id='automatic',type='toggle',label='Automatic export',default=True,description='Export the published site when it changes. Turn off to keep the current preview frozen.'),
  dict(id='poll_seconds',type='number',label='Check for published changes (seconds)',min=2,max=86400,step=1,default=3,description='Minimum 2 seconds. Saved settings are checked separately every 10 seconds.'),
  dict(id='settle_seconds',type='number',label='Wait after the last change (seconds)',min=5,max=86400,step=1,default=6,description='Allow publishing to finish before exporting. Minimum 5 seconds.'),
  dict(id='provide_robots',type='toggle',label='Include robots.txt',default=True,description='Use the CMS file when available. Otherwise generate it from the rules below.'),
  dict(id='robots_rules',type='textarea',label='Fallback robots.txt rules',rows=5,default='User-agent: *\nAllow: /',description='Public text. A Sitemap line is added when a sitemap is exported and no Sitemap line is present.'),
  dict(id='provide_sitemap',type='toggle',label='Include sitemap.xml',default=True,description='Prefer the CMS sitemap. Otherwise list published pages except noindex pages, using the public site origin.'),
  dict(id='provide_favicon',type='toggle',label='Include favicon.ico',default=True,description='Prefer the CMS file. Otherwise convert the published favicon. Use a square PNG up to 256 px or an ICO. Missing icons produce a warning.')])
manifest['settings'] += [
 dict(id='public_origin',type='url',label='Public site origin',default='http://localhost:3001',description='Origin for absolute links, without a path. The source remains the local CMS.'),
 dict(id='remote_enabled',type='toggle',label='Upload after automatic export',default=False,description='When enabled, saving a valid target can immediately upload the published site and overwrite matching files. Configure first, enable last.'),
 dict(id='protocol',type='select',label='Transfer protocol',default='ftps',options=[dict(label=l,value=v) for l,v in [('Explicit FTPS (TLS)','ftps'),('SFTP (SSH)','sftp'),('FTP (unencrypted)','ftp')]]),
 dict(id='host',type='text',label='Server hostname',placeholder='ftp.example.com'),
 dict(id='port',type='number',label='Server port',default=0,min=0,max=65535,step=1,description='0 selects 21 for FTP or explicit FTPS and 22 for SFTP.'),
 dict(id='username',type='text',label='Username'),
 dict(id='password',type='password',label='Transfer password or SSH key passphrase',secret=True),
 dict(id='remote_root',type='text',label='Existing remote directory',placeholder='/html',description='Use a dedicated absolute path below root.'),
 dict(id='passive',type='toggle',label='Passive FTP / FTPS',default=True),
 dict(id='known_hosts',type='textarea',label='Verified SSH known_hosts entry (SFTP)',rows=3,description='Paste the host key verified with your provider. SFTP requires the Paramiko image.'),
 dict(id='ssh_key',type='textarea',label='SSH private key (optional, SFTP)',secret=True,rows=3),
 dict(id='allow_insecure_ftp',type='toggle',label='Allow unencrypted FTP',default=False,description='Plain FTP transmits your password and site without encryption.'),
 dict(id='delete_managed',type='toggle',label='Delete previously exported files removed from the site',default=False,description='Only files tracked for this target are eligible. Leave off unless required.'),
 dict(id='pair_key',type='password',label='Companion pairing key',secret=True,description='For connection tests and remote transfers. Paste the key from static-output/pairing-key.txt. Never use your hosting password here.')
]
header='/*\n'+(base.parent/'LICENSE').read_text(encoding='utf8')+'*/\n'
with zipfile.ZipFile(base.parents[1]/'static-deploy-local.zip','w',zipfile.ZIP_DEFLATED) as z:
 z.writestr('plugin.json',json.dumps(manifest,indent=2))
 for target,source in [('editor/index.js','local.mjs'),('server/index.js','local-server.js'),('admin/configuration-runtime.js','configuration.mjs')]:
  z.writestr(target,header+(base/source).read_text(encoding='utf8'))
