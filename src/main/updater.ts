const RELEASES_API = 'https://api.github.com/repos/Madmasx/mensajeria-hub/releases/latest';
const ALLOWED_PREFIX = 'https://github.com/Madmasx/mensajeria-hub/';

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  checkedAt: number;
  error?: string;
}

function parseVersion(raw: string): [number, number, number] {
  const clean = String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10) || 0);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const [lMaj, lMin, lPat] = parseVersion(latest);
  const [cMaj, cMin, cPat] = parseVersion(current);
  if (lMaj !== cMaj) return lMaj > cMaj;
  if (lMin !== cMin) return lMin > cMin;
  return lPat > cPat;
}

export async function checkForUpdates(currentVersion: string): Promise<UpdateInfo> {
  const checkedAt = Date.now();
  try {
    const res = await fetch(RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `mensajeria-hub/${currentVersion}`
      },
      signal: AbortSignal.timeout(6000)
    });

    if (res.status === 404) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseUrl: `${ALLOWED_PREFIX}releases`,
        checkedAt
      };
    }

    if (!res.ok) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseUrl: `${ALLOWED_PREFIX}releases`,
        checkedAt,
        error: `HTTP ${res.status}`
      };
    }

    const data = (await res.json()) as { tag_name?: string; html_url?: string };
    const latestVersion = String(data.tag_name ?? currentVersion).replace(/^v/i, '');
    const rawUrl = String(data.html_url ?? '');
    const releaseUrl = rawUrl.startsWith(ALLOWED_PREFIX) ? rawUrl : `${ALLOWED_PREFIX}releases/latest`;
    const hasUpdate = isNewerVersion(latestVersion, currentVersion);

    return {
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseUrl,
      checkedAt
    };
  } catch (err) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseUrl: `${ALLOWED_PREFIX}releases`,
      checkedAt,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
