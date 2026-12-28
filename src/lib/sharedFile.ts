// The service worker (public/sw.js) keeps a file shared from another app here.
const CACHE = 'unibudget-shared-file';
const KEY = '/shared-file';
const MAX_AGE_MS = 60 * 60 * 1000;

/** Whether a recently shared file is waiting. An old one is deleted. */
export async function hasSharedFile(): Promise<boolean> {
  try {
    const stored = await (await caches.open(CACHE)).match(KEY);
    if (!stored) return false;
    if (Date.now() - Number(stored.headers.get('X-Shared-At')) < MAX_AGE_MS) return true;
    await caches.delete(CACHE);
  } catch {
    // Storage can be unavailable, for example in a private window.
  }
  return false;
}

/** Takes the shared file out, so it is not kept on the device. */
export async function takeSharedFile(): Promise<File | null> {
  if (!(await hasSharedFile())) return null;
  const stored = await (await caches.open(CACHE)).match(KEY);
  await caches.delete(CACHE);
  if (!stored) return null;
  return new File([await stored.blob()], decodeURIComponent(stored.headers.get('X-File-Name') ?? 'Shared file'));
}
