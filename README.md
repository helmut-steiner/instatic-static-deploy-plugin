# Instatic Static Deploy Plugin

## Local Docker integration · 0.5.0 (experimental)

Configure static exports and hosting in Instatic 1.0.0 or later. The private [Docker companion](https://github.com/helmut-steiner/instatic-static-deploy-companion) reads published files, serves the preview and handles FTP, explicit FTPS or SFTP. Companion 0.4.0 remains compatible. The local setup needs no public webhook.

### Install or update

1. From this repository, run `python plugin/build_local.py` with Python 3. This writes `static-deploy-local.zip` in the parent directory.
2. In **Plugins → Upload Plugin**, select the ZIP and review the permissions. For an existing installation, see the [1.0 migration guide](MIGRATION-1.0.md). The editor and admin page run trusted JavaScript in the browser.
3. Reload the admin and open **Static Deploy** in the top navigation. Set the public site origin and export options. Keep remote uploads off during setup.
4. Start the companion using its local Compose example. It polls the plugin over a private Docker network and reads the published volume through a read-only mount.

### Open the static preview

On the computer running Docker, visit [http://127.0.0.1:8787/](http://127.0.0.1:8787/) or choose **Open local static preview** from the editable Site dock or Spotlight (**Ctrl+K** or **Cmd+K**). The preview serves the latest successful export of published content. The top navigation link opens settings.

The companion prefers valid CMS versions of robots.txt, sitemap.xml and favicon.ico. When an enabled file is missing it uses the public rules, published routes or linked favicon to generate a fallback where possible. Linked assets are still collected even when you disable an optional root file.

### Configure hosting

The **Static Deploy** page combines the 21 settings with a connection check and save action. The companion keeps its pairing key in `static-output/pairing-key.txt`. Protect that directory and publish only its `site` subdirectory. Keep host ports bound to loopback. The pairing key and transfer credentials travel over private HTTP inside the Docker network.

- **Test connection** uses the current draft. It checks login and access to an existing directory without saving, uploading or deleting files. An existing automatic deployment continues independently.
- **Save settings** persists the draft. A masked secret (`***`) keeps its current value. Enter a replacement or explicitly clear it when switching destinations. Avoid editing in multiple tabs.
- **Upload after automatic export** can immediately overwrite files when automatic export is on. The dedicated page asks for confirmation. The generic Settings dialog bypasses that extra check. Managed deletion is separately opt-in.

Only users with `plugins.configure` can test, read the test status or save the settings. Keep the page open during the check. The companion normally polls every ten seconds. SFTP requires Paramiko and a verified host key. Plain FTP requires explicit opt-in and sends credentials in clear text.

### Local tests

Use Node.js 22 or later and Python 3. The tests use simulated host APIs and verify the ZIP payload and manifest.

```sh
node tests/local.cjs
node --experimental-vm-modules --test tests/instatic-1.0.test.cjs tests/settings-save.cjs
python tests/instatic_1_0_package.py
```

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
