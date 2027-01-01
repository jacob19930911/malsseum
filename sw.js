// 홈 화면 앱용: 화면 파일을 저장해 두고, 새 판이 있으면 다음에 열 때 바뀜. 원고(데이터베이스)는 저장하지 않음
const V = 'sermon-v1';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'search.js', 'extract.js', 'hwptext.js', 'config.js', 'supa.js', 'supabase.min.js', 'gate.css', 'fonts/pretendard.css', 'fonts/gowun-batang.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('sermon-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // 데이터베이스 요청은 그대로
  // 먼저 인터넷에서 새것을 받고, 안 되면 저장해 둔 것
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
