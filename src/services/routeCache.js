const CACHE_NAME = "trailtracker-routes-v3";
const LEGACY_CACHE_NAME = "trailtracker-routes-v2";
const CACHE_URL = `${window.location.origin}/__trailtracker__/routes.json`;

export async function readCachedRoutes() {
  if (!("caches" in window)) return null;

  try {
    const cache = await window.caches.open(CACHE_NAME);
    const response = await cache.match(CACHE_URL);
    if (!response) return null;

    const cached = await response.json();
    if (
      !Number.isFinite(cached.fetchedAt) ||
      !Array.isArray(cached.routes)
    ) {
      return null;
    }
    return cached;
  } catch (cacheError) {
    console.warn("Could not read cached routes:", cacheError);
    return null;
  }
}

export async function writeCachedRoutes(routes) {
  if (!("caches" in window)) return;

  try {
    const cache = await window.caches.open(CACHE_NAME);
    await cache.put(
      CACHE_URL,
      new Response(JSON.stringify({ fetchedAt: Date.now(), routes }), {
        headers: { "Content-Type": "application/json" },
      }),
    );
    await window.caches.delete(LEGACY_CACHE_NAME);
  } catch (cacheError) {
    console.warn("Could not cache routes:", cacheError);
  }
}

export async function invalidateRouteCache() {
  if (!("caches" in window)) return;

  try {
    await Promise.all([
      window.caches.delete(CACHE_NAME),
      window.caches.delete(LEGACY_CACHE_NAME),
    ]);
  } catch (cacheError) {
    console.warn("Could not invalidate cached routes:", cacheError);
  }
}
