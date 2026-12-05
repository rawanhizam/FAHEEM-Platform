import {
  buildVersionedCacheNames,
  classifyRequestCachePolicy,
  selectOutdatedCacheNames,
} from './services/domain/pwaUpdatePolicy.ts';

declare const __APP_VERSION__: string;

interface PrecacheEntry {
  url: string;
  revision?: string | null;
}

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwFetchEvent extends SwExtendableEvent {
  request: Request;
  respondWith(response: Response | Promise<Response>): void;
}

interface SwMessageEvent extends SwExtendableEvent {
  data: unknown;
  ports: ReadonlyArray<MessagePort>;
  source: { postMessage(message: unknown): void } | null;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  location: Location;
  caches: CacheStorage;
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
  };
  addEventListener(type: 'install', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
}

const sw = self as unknown as SwGlobalScope;
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
const CACHES = buildVersionedCacheNames(APP_VERSION);
const NETWORK_PAGE_TIMEOUT_MS = 4500;

function extractPrecacheUrls(manifestEntries: Array<PrecacheEntry | string>): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];

  for (const entry of manifestEntries || []) {
    const rawUrl = typeof entry === 'string' ? entry : entry?.url;
    if (!rawUrl) continue;
    const normalized = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
    const pathname = normalized.split('?')[0];

    // Never precache entry HTML, version manifest, SW script, or API paths cache-first
    if (
      pathname === '/' ||
      pathname === '/index.html' ||
      pathname === '/version.json' ||
      pathname === '/manifest.webmanifest' ||
      pathname === '/sw.js' ||
      pathname.startsWith('/api/')
    ) {
      continue;
    }

    if (!seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
    }
  }

  if (!seen.has('/offline.html')) {
    urls.push('/offline.html');
  }

  return urls;
}

// InjectManifest anchor required by vite-plugin-pwa (must literally reference self.__WB_MANIFEST)
const PRECACHE_MANIFEST = (self as unknown as SwGlobalScope).__WB_MANIFEST || [];
const PRECACHE_URLS = extractPrecacheUrls(PRECACHE_MANIFEST);

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await sw.caches.open(CACHES.precache);
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            const req = new Request(url, { cache: 'reload' });
            const res = await fetch(req);
            if (res.ok) {
              await cache.put(url, res.clone());
            }
          } catch {
            // Skip transient individual asset error so install remains resilient
          }
        })
      );
    })()
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const existingNames = await sw.caches.keys();
      const outdated = selectOutdatedCacheNames(existingNames, APP_VERSION);
      await Promise.all(outdated.map((name) => sw.caches.delete(name)));
      await sw.clients.claim();
    })()
  );
});

sw.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | null;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    event.waitUntil(sw.skipWaiting());
    return;
  }

  if (data.type === 'GET_VERSION') {
    const payload = { type: 'SW_VERSION', version: APP_VERSION };
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage(payload);
    } else if (event.source && typeof event.source.postMessage === 'function') {
      event.source.postMessage(payload);
    }
  }
});

async function fetchWithTimeout(request: Request, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function handleNetworkFirstPage(request: Request): Promise<Response> {
  const pagesCache = await sw.caches.open(CACHES.pages);
  try {
    // Always bypass HTTP disk cache on navigation so newly deployed HTML is loaded immediately
    const freshRequest = new Request(request.url, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'follow',
    });
    const networkResponse = await fetchWithTimeout(freshRequest, NETWORK_PAGE_TIMEOUT_MS);
    const contentType = networkResponse.headers.get('content-type') || '';
    if (networkResponse.ok && contentType.includes('text/html')) {
      const copyForRoute = networkResponse.clone();
      const copyForRoot = networkResponse.clone();
      await Promise.all([
        pagesCache.put(request.url, copyForRoute),
        pagesCache.put('/', copyForRoot),
      ]);
    }
    return networkResponse;
  } catch {
    const cachedExact = await pagesCache.match(request.url);
    if (cachedExact) return cachedExact;

    const cachedRoot = await pagesCache.match('/');
    if (cachedRoot) return cachedRoot;

    const precache = await sw.caches.open(CACHES.precache);
    const offlinePage = await precache.match('/offline.html');
    if (offlinePage) return offlinePage;

    return new Response('أنت غير متصل بالإنترنت حالياً.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function handleNetworkFirstManifest(request: Request): Promise<Response> {
  const staticCache = await sw.caches.open(CACHES.staticAssets);
  try {
    const response = await fetch(new Request(request.url, { cache: 'no-cache' }));
    if (response.ok) {
      await staticCache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await staticCache.match(request);
    if (cached) return cached;
    return new Response('{}', {
      status: 503,
      headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' },
    });
  }
}

async function handleCacheFirst(request: Request, cacheName: string, allowOpaque: boolean): Promise<Response> {
  const cache = await sw.caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: false });
  if (cached) {
    return cached;
  }

  const response = await fetch(request);
  const isCacheable =
    response.ok || (allowOpaque && response.type === 'opaque' && response.status === 0);
  if (isCacheable) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function handleStaleWhileRevalidate(request: Request, cacheName: string): Promise<Response> {
  const cache = await sw.caches.open(cacheName);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then(async (response) => {
      if (response.ok && response.type === 'basic') {
        await cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    return cached;
  }

  const networkResponse = await networkPromise;
  if (networkResponse) {
    return networkResponse;
  }

  return new Response('', { status: 504 });
}

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  const policy = classifyRequestCachePolicy({
    url: request.url,
    origin: sw.location.origin,
    method: request.method,
    mode: request.mode,
    destination: request.destination,
    hasAuthHeader: request.headers.has('authorization'),
  });

  if (policy === 'network_only') {
    // Do not intercept sensitive API, auth, version.json, or non-GET requests
    return;
  }

  if (policy === 'network_first_page') {
    event.respondWith(handleNetworkFirstPage(request));
    return;
  }

  if (policy === 'network_first_manifest') {
    event.respondWith(handleNetworkFirstManifest(request));
    return;
  }

  if (policy === 'cache_first_asset') {
    event.respondWith(handleCacheFirst(request, CACHES.precache, false));
    return;
  }

  if (policy === 'cache_first_font') {
    event.respondWith(handleCacheFirst(request, CACHES.fonts, true));
    return;
  }

  if (policy === 'stale_while_revalidate_static') {
    event.respondWith(handleStaleWhileRevalidate(request, CACHES.staticAssets));
  }
});
