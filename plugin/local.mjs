// Instatic >= 1.0 renders and owns the Site dock and Command Spotlight UI.
export function activate(api) {
  api.editor.commands.register({
    id: 'staticdeploy.companion.preview',
    label: 'Open local static preview',
    iconName: 'external-link-solid',
    keywords: ['static', 'deploy', 'preview'],
    showInSiteDock: true,
    run: () => { window.open('http://127.0.0.1:8787/', '_blank', 'noopener,noreferrer'); }
  });
}
