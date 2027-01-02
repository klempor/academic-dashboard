// Service worker: network-first for the app shell (always fresh when online), cache fallback offline.
// Catalog data and course files are cached the same way so added courses keep working offline.
const CACHE = 'academic-dashboard-v3.7.0';
const SHELL = [
    './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg',
    'js/main.js', 'js/store.js', 'js/actions.js', 'js/flows.js', 'js/demo.js', 'js/config.js',
    'js/core/agent.js', 'js/core/booklet.js', 'js/core/emoji.js', 'js/core/dates.js', 'js/core/grades.js', 'js/core/ics.js', 'js/core/lookup.js', 'js/core/syllabus.js', 'js/core/merge.js',
    'js/core/planner.js', 'js/core/schema.js', 'js/core/semester.js', 'js/core/streak.js', 'js/core/share.js', 'js/core/util.js',
    'js/services/catalog.js', 'js/services/documents.js', 'js/services/sync.js', 'js/services/university.js', 'js/vendor/lz-string.js',
    'js/ui/components.js', 'js/ui/emoji.js', 'js/ui/institution.js', 'js/ui/fun.js', 'js/ui/account.js', 'js/ui/events.js', 'js/ui/forms.js', 'js/ui/html.js', 'js/ui/icons.js', 'js/ui/import.js', 'js/ui/overlay.js', 'js/ui/uistate.js',
    'js/views/catalog.js', 'js/views/course.js', 'js/views/courses.js', 'js/views/settings.js', 'js/views/today.js', 'js/views/week.js', 'js/views/welcome.js',
];

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
});

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== location.origin) return; // API / raw.githubusercontent: straight to network
    event.respondWith(
        fetch(req)
            .then(res => {
                if (res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE).then(c => c.put(req, copy));
                }
                return res;
            })
            .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))),
    );
});
