# Instatic Static Deploy Plugin

## Local Docker integration · 0.4.0 (experimental)

Run **python plugin/build_local.py** in this repository. Upload **static-deploy-local.zip** from the repository's parent folder in Instatic → Plugins. Use the matching companion's local_preview.py service. The toolbar opens http://127.0.0.1:8787/ and requires unsandboxed editor code. Reload open editor tabs after updates. The styling relies on the Instatic 0.0.22 toolbar markup, with a text fallback.

Open **Plugins → Static Deploy Companion → Settings**. Set the public site origin to your production origin before deploying. Each enabled root file prefers a valid CMS response on every export. When unavailable, the companion writes robots.txt from your public rules, generates sitemap.xml from published routes excluding noindex, and attempts to convert a linked local favicon. A missing icon is a warning. A disabled switch skips the additional root file, while assets linked by HTML are still exported.

Use only on a trusted isolated Docker network with loopback-only host ports. The public GET route exposes non-sensitive settings including robots rules. A paired companion can also retrieve transfer secrets when both automatic export and upload are enabled, or for a one-time connection check explicitly requested in Settings. These travel over the internal HTTP connection. Protect the pairing key and never publish the output parent directory. Configure one target in the settings dialog and enable uploads last. Saving changes can trigger an immediate deployment after settling. Test with staging first.

### Test a connection without deploying

Open **Plugins > Static Deploy Companion > Settings** and fill in the transfer fields and companion pairing key. Leave uploads off during setup. Press **Test connection** before saving. This checks the current dialog values, even if automatic export and upload are both off. It does not save edits, queue an export, or check write permissions. A separate scheduled deployment already enabled in the saved settings is unaffected.

The test logs in and checks access to the existing destination directory. FTP/explicit FTPS uses CWD. SFTP verifies the host key, checks each directory component, then changes directory. SFTP requires the Paramiko image and a verified known_hosts entry. No remote file or directory is created, modified, or deleted. Plain FTP requires explicit opt-in and sends credentials in clear text.

Only CMS users with plugins.configure can start a check and read its result. The request remains in plugin memory for up to 25 seconds while awaiting pickup. Only a companion presenting the matching key can claim it. After pickup, the plugin discards the draft credentials and waits up to 60 seconds for an authenticated result code. The settings poll normally takes up to 10 seconds. Keep the dialog open to see the result. Enter fresh credentials when changing servers, protocol, username, port, SSH host verification or pairing key. No saved password or private key is returned to the browser.

## Legacy webhook build · 0.1.0

The following instructions apply to build.py only.

**Experimental — v0.1.0, first draft. Not production-ready.**

> Independent, unofficial plugin; not affiliated with or endorsed by Instatic. The JavaScript integration has only been tested with a mocked SDK and HTTP client. Installation, permissions, runtime routes, publish hooks and editor toolbar behavior have not been verified in a real Instatic instance. Use a disposable staging installation. Do not enable the optional editor integration without reviewing the code and permissions.

This optional Instatic CMS plugin queues deployments of the last published website via the [Instatic Static Deploy Companion](https://github.com/helmut-steiner/instatic-static-deploy-companion). The separate Docker companion handles static export, validation and FTP/FTPS/SFTP transfers. The plugin itself contains no FTP client or hosting credentials.

## Architecture and limitations

```text
Instatic plugin (sandboxed server code)
  | authenticated HTTPS /deploy and /status
  v
Static Deploy Companion (Docker)
  | validated published HTML and assets
  v
Dedicated staging server (SFTP / FTPS / FTP)
```

Instatic's QuickJS-WASM sandbox does not expose raw sockets or filesystem access and restricts outbound requests to approved public hosts. The plugin requires a legitimately reachable public HTTPS hostname for a reverse proxy to the companion. Do not disable the sandbox's network restrictions. The companion's read-only publish-volume watcher is the preferred method of automatic deployment: `publish.after` may run per page, before the final slot switch. Notifications are hints, not proof of publication completion.

## Setup

1. Install and configure the separate companion following its README; test export and deployment to a dedicated staging document root first.
2. Configure an HTTPS reverse proxy with a valid certificate, a dedicated hostname, authentication and rate limiting. Expose only `/deploy` and `/status`; keep the underlying companion HTTP port bound to loopback. The companion validates the bearer token on every API call. Do not directly expose its unencrypted HTTP server.
3. Generate a companion API token of at least 32 characters and keep it secret.
4. Build a host-specific plugin package with Python 3 (standard library only):

```sh
python plugin/build.py https://deploy.example.com --output static-deploy-plugin.zip
```

Replace `deploy.example.com` with your actual public HTTPS hostname. The ZIP includes the host-specific manifest and sandboxed server JS, but no credentials. Install the generated ZIP via the Instatic Plugins administration page, approve the required permissions and configure the same API token in plugin settings. Leave **Send publish notifications** disabled if using the companion watcher. The plugin does not publish drafts.

The server registers the following authenticated CMS admin routes (requiring `plugins.configure`):

- `POST /admin/api/cms/plugins/staticdeploy.companion/runtime/deploy` — queue deployment of all configured targets; a queued response does not imply completion.
- `GET /admin/api/cms/plugins/staticdeploy.companion/runtime/status` — read latest companion status.

### Optional editor button

```sh
python plugin/build.py https://deploy.example.com --editor-button --output static-deploy-plugin.zip
```

This additionally requests `editor.code`, `editor.commands`, and `editor.toolbar`, including permission to run unsandboxed browser code. The optional button calls the authenticated CMS admin route, not the companion API directly. It does not expose the bearer token to browser code. The server-only package is the safer default. The editor feature is experimental and may need adaptation to your Instatic version.

### Security and current scope

- Use dedicated test hosting and a dedicated reverse proxy endpoint. No actual credentials are committed or packaged.
- Keep the API token secret; never place it in source, the browser, logs, or a public issue.
- No native FTP/SFTP, multi-tenant management, rollback, or production-readiness guarantee.
- Review the companion logs after triggering a deployment and check the exported site. Dynamic pages and protected content are not supported.
- No live Instatic installation or real network integration has been validated.

## Development

```sh
node tests/test_plugin.cjs
python plugin/build.py https://deploy.example.com --output /tmp/server-only.zip
python plugin/build.py https://deploy.example.com --editor-button --output /tmp/with-editor.zip
```

The test exercises mocked publish hooks, capability-gated admin routes, token use, queue responses and the optional editor button. It is not a real CMS integration test. The GitHub Actions workflow runs the mock test and checks both generated packages. No live CMS or hosting endpoint is needed for these checks.

Upstream SDK reference: https://github.com/CoreBunch/Instatic/blob/main/docs/features/plugin-system.md (reviewed December 12, 2026).

## License

[MIT](LICENSE). Instatic is a separate upstream project.
