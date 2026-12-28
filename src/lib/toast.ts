let region: HTMLDivElement | undefined;

/** A short confirmation at the bottom of the screen that goes away by itself. */
export function showToast(message: string): void {
  if (!region) {
    region = document.createElement('div');
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    document.body.append(region);
  }
  const toast = Object.assign(document.createElement('p'), { className: 'toast', textContent: message });
  region.replaceChildren(toast);
  window.setTimeout(() => toast.remove(), 4500);
}
