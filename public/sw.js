const CACHE_NAME = 'hengheng-v11';
const STATIC_ASSETS = [
    './',
    'index.html',
    'yearly.html',
    'planner.html',
    'logo.svg',
    'apple-touch-icon.png',
    'icon-192.png',
    'icon-512.png',
    'manifest.json',
    'sync.js',
    'https://cdn.jsdelivr.net/npm/chart.js',
    'https://fonts.googleapis.com/css2?family=Sarabun:wght@300;400;500;600;700;800&display=swap'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => {
            return cache.addAll(STATIC_ASSETS).catch(err => {
                console.warn('Some assets could not be cached immediately:', err);
            });
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys => {
            return Promise.all(
                keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
            );
        })
    );
    self.clients.claim();
});

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);

    // For API & Supabase calls, bypass SW cache (sync.js handles IndexedDB offline storage)
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/export-csv') || url.hostname.endsWith('supabase.co')) {
        return;
    }

    // Network-first with cache fallback for HTML pages and assets
    event.respondWith(
        fetch(event.request)
            .then(networkResponse => {
                if (networkResponse && networkResponse.status === 200 && event.request.method === 'GET') {
                    const responseClone = networkResponse.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
                }
                return networkResponse;
            })
            .catch(() => {
                return caches.match(event.request).then(cachedResponse => {
                    if (cachedResponse) return cachedResponse;
                    if (event.request.mode === 'navigate') {
                        if (url.pathname === '/yearly') return caches.match('/yearly.html');
                        if (url.pathname === '/planner') return caches.match('/planner.html');
                        return caches.match('/');
                    }
                    return new Response('Offline', { status: 503, statusText: 'Offline' });
                });
            })
    );
});
