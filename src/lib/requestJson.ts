/** Calls UniBudget's own server from a page, with errors a person can act on. */
export async function requestJson<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error('Unable to reach the server. Check your connection and try again.');
  }
  if (response.status === 401) {
    window.location.assign('/login');
    throw new Error('Your session has ended. Please log in again.');
  }
  const result = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? 'Something went wrong. Please try again.');
  return result;
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : 'Something went wrong.');

export const showDate = (date: string): string =>
  new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`));

/** Today where the person is, not in UTC. */
export function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
