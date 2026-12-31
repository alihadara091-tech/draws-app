const cacheName='draws-assets-v1';
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(['./offline.html','./icon-192.png']))));
self.addEventListener('fetch',e=>{
    if(e.request.mode==='navigate' && e.request.url.startsWith(self.registration.scope))
        e.respondWith(fetch(e.request).catch(()=>caches.match('./offline.html')));
});
self.addEventListener('push',event=>event.waitUntil(self.registration.showNotification('قسائم وسحوبات',{
    body:'لديك تحديث جديد. افتح التطبيق للاطلاع عليه.',icon:'./icon-192.png',tag:'draws-update'
})));
self.addEventListener('notificationclick',event=>{
    event.notification.close();
    event.waitUntil(clients.openWindow(self.registration.scope+'?inbox=1'));
});
