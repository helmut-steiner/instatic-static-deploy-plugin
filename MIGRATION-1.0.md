# Move Static Deploy from 0.4.0 to 0.5.0

This guide covers the local Docker setup. It requires Instatic 1.0.0 or later and works with [companion 0.4.0](https://github.com/helmut-steiner/instatic-static-deploy-companion). The local plugin keeps its ID, all 21 setting definitions and the existing companion protocol.

## Upgrade the CMS first

1. Stop the companion with `docker compose stop deploy` in the Compose project. An already configured deployment can start as soon as the companion resumes polling.
2. Follow the [Instatic upgrade guide](https://github.com/CoreBunch/Instatic/blob/v1.0.0/docs/deployment/upgrading.md). Back up the database, uploads, Compose settings and original secret key. Keep SQLite sidecar files with the database when making an offline copy. Keep the backup private.
3. Check `docker compose ps instatic` to see which image is actually running. Pulling an image leaves the running container on its previous version. For a service called `instatic`, update the image pin in Compose, preserve its storage and environment, then recreate just that service.

   ```sh
   docker compose pull instatic
   docker compose up -d --no-deps --wait instatic
   docker compose ps instatic
   ```

4. Verify [CMS health](http://127.0.0.1:3001/health) and check that the admin shows the existing site. If it shows a new-site setup screen, stop and check the storage mount. If rolling back after database migration, restore the pre-upgrade backup before starting the older image.

## Upgrade the plugin in place

Run `python plugin/build_local.py` from the plugin repository. The builder writes `static-deploy-local.zip` in the repository's parent directory, replacing any previous file of that name. In **Plugins → Upload Plugin**, select the ZIP and review the update for `staticdeploy.companion`. Keep the existing installation so Instatic can retain its settings.

| Permission | Use |
| --- | --- |
| `editor.code` | Run trusted browser code for the editor and configuration page |
| `editor.commands` | Register the preview action in the Site dock and Spotlight |
| `admin.navigation` | Add the Static Deploy configuration page |
| `cms.routes` | Protect settings saves and connection checks with `plugins.configure` |
| `cms.routes.public` | Let the private companion poll settings and return test results |

The local build drops the experimental toolbar integration. It uses [stable Instatic 1.0 SDK permissions](https://github.com/CoreBunch/Instatic/blob/v1.0.0/src/core/plugin-sdk/surface.ts) and does not request outbound network access. The admin component loads Instatic's React, UI and hook modules directly from `/runtime/`. This avoids dependence on a cached admin page's package aliases. The Python builder needs no npm or Bun installation.

## Check the result

- Reload the Site editor and open **Static Deploy** in the top navigation. Check the existing settings. Keep **Upload after automatic export** off. Use the dedicated page when saving, since the generic plugin dialog bypasses its extra upload confirmation.
- Restart the existing companion with `docker compose start deploy`. With **Automatic export** enabled and a published site available, check for a fresh success in `static-output/status.json` and open [the local preview](http://127.0.0.1:8787/).
- In the editable Site workspace, hover over the icon below Dependencies or use **Ctrl+K** or **Cmd+K** and search for **Open local static preview**. Instatic 1.0.0 can show a box as the fallback icon. If the command is missing, check the running version, the two editor permissions and any editor activation error under Plugins. Instatic 0.0.22 could register Spotlight commands but did not display them in the Site dock.
- If configuring hosting, use a staging account. Pair the companion and choose **Test connection** before saving. A successful check confirms login and directory access only. Enable remote uploads only after checking the destination and exported files.
