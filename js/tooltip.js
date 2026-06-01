// Shared tooltip helper.

let el = null;
function ensure() {
  if (el) return el;
  el = document.createElement('div');
  el.className = 'tooltip';
  document.body.appendChild(el);
  return el;
}

export function show(html, ev, variant) {
  const t = ensure();
  t.className = 'tooltip visible' + (variant ? ` tooltip-${variant}` : '');
  t.innerHTML = html;
  move(ev);
}

export function move(ev) {
  if (!el) return;
  const pad = 14;
  const { innerWidth, innerHeight } = window;
  const rect = el.getBoundingClientRect();
  let x = ev.clientX + pad;
  let y = ev.clientY + pad;
  if (x + rect.width > innerWidth) x = ev.clientX - rect.width - pad;
  if (y + rect.height > innerHeight) y = ev.clientY - rect.height - pad;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

export function hide() {
  if (!el) return;
  el.className = 'tooltip';
}
