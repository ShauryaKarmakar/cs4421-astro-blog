interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let offered: InstallPromptEvent | null = null;
const listeners: ((ready: boolean) => void)[] = [];
const tell = () => listeners.forEach((listener) => listener(offered !== null));

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offered = event as InstallPromptEvent;
    tell();
  });
}

/** Calls back now, and again when the browser is ready to install. */
export function onInstallReady(listener: (ready: boolean) => void): void {
  listeners.push(listener);
  listener(offered !== null);
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!offered) return 'unavailable';
  const event = offered;
  offered = null; // The browser allows each prompt to be used once.
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === 'dismissed') tell();
  return outcome;
}

export const isInstalled = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function deviceKind(agent = navigator.userAgent, touchPoints = navigator.maxTouchPoints): 'ios' | 'android' | 'computer' {
  if (/android/i.test(agent)) return 'android';
  // iPads present themselves as Macs, but Macs have no touch screen.
  if (/iphone|ipad|ipod/i.test(agent) || (/macintosh/i.test(agent) && touchPoints > 1)) return 'ios';
  return 'computer';
}
