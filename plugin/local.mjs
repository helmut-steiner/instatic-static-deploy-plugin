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
let observer;
export function deactivate() { observer?.disconnect(); }
