/* KirimCepat Service Worker - PWA Offline Shell & Asset Cache */
const CACHE_NAME = 'kirimcepat-pwa-v1';

const APP_SHELL_URLS = [
    './',
    './index.html',
    './manifest.json'
];

const CDN_ASSETS = [
    'https://cdn.tailwindcss.com',
    'https://unpkg.com/peerjs@1.5.1/dist/peerjs.min.js',
    'https://unpkg.com/mqtt@5.10.1/dist/mqtt.min.js',
    'https://cdn.jsdelivr.net/npm/sweetalert2@11',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
    'https://unpkg.com/html5-qrcode'
];

const BYPASS_HOSTS = [
    'peerjs.com',
    '0.peerjs.com',
    'broker.emqx.io',
    'broker.hivemq.com',
    'test.mosquitto.org',
    'api.ipify.org',
    'api64.ipify.org',
    'icanhazip.com',
    'ipapi.co',
    'cloudflare.com/cdn-cgi/trace'
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        await cache.addAll(APP_SHELL_URLS);
        await Promise.allSettled(
            CDN_ASSETS.map(async (url) => {
                try {
                    const req = new Request(url, { mode: 'cors' });
                    const res = await fetch(req);
                    if (res && (res.ok || res.type === 'opaque')) {
                        await cache.put(url, res);
                    }
                } catch (e) {
                    try {
                        const opaqueRes = await fetch(new Request(url, { mode: 'no-cors' }));
                        if (opaqueRes) await cache.put(url, opaqueRes);
                    } catch (_) {}
                }
            })
        );
        self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(
            keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        );
        await self.clients.claim();
    })());
});

function shouldBypass(url) {
    if (!url.startsWith('http://') && !url.startsWith('https://')) return true;
    return BYPASS_HOSTS.some((host) => url.includes(host));
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    if (shouldBypass(request.url)) return;

    // Navigation requests: Network-first with cached index.html fallback for offline launch
    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const networkRes = await fetch(request);
                if (networkRes && networkRes.ok) {
                    const cache = await caches.open(CACHE_NAME);
                    cache.put('./index.html', networkRes.clone());
                }
                return networkRes;
            } catch (e) {
                const cached = await caches.match('./index.html') || await caches.match('./');
                return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
            }
        })());
        return;
    }

    // Static & CDN assets: Cache-first with background refresh (stale-while-revalidate)
    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request, { ignoreSearch: false });
        const networkFetch = fetch(request).then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
                cache.put(request, res.clone());
            }
            return res;
        }).catch(() => null);

        if (cached) {
            event.waitUntil(networkFetch);
            return cached;
        }
        const fresh = await networkFetch;
        return fresh || new Response('', { status: 504, statusText: 'Offline' });
    })());
});
