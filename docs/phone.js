const installButton=$('install');
const pushButton=$('push-toggle');
window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    installButton.hidden=false;
    installButton.onclick=async()=>{
        installButton.hidden=true;
        await event.prompt();
    };
});
let pushManager;
async function unsubscribeDevice() {
    const subscription=await pushManager?.getSubscription();
    if(!subscription) return;
    await subscription.unsubscribe();
    await supabaseClient.rpc('register_draw_device',{p_endpoint:subscription.endpoint,p_enable:false});
    pushButton.textContent='تفعيل إشعارات الهاتف';
}
async function setupPhone() {
    if(!('serviceWorker' in navigator)) throw Error();
    await navigator.serviceWorker.register('./sw.js');
    const registration=await navigator.serviceWorker.ready;
    pushManager=registration.pushManager;
    if(!pushManager || !('Notification' in window)) throw Error();
    const enabled=await pushManager.getSubscription();
    if(enabled) pushButton.textContent='إيقاف إشعارات الهاتف';
    pushButton.onclick=async()=>{
        pushButton.disabled=true;
        try {
            if(await pushManager.getSubscription()) return await unsubscribeDevice();
            if(await Notification.requestPermission()!=='granted') return alert('لم يتم منح الإذن. يمكنك تغييره من إعدادات المتصفح.');
            const res=await fetch(cfg.SUPABASE_URL+'/functions/v1/draw-alert');
            if(!res.ok) throw Error();
            const {key}=await res.json();
            const sub=await pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
            const {error}=await supabaseClient.rpc('register_draw_device',{p_endpoint:sub.endpoint,p_enable:true});
            if(error) { await sub.unsubscribe(); throw error; }
            pushButton.textContent='إيقاف إشعارات الهاتف';
            await registration.showNotification('تم تفعيل الإشعارات',{icon:'./icon-192.png'});
        } catch { alert('تعذّر تحديث الاشتراك. تحقق من دعم المتصفح وأذونات الإشعارات.'); }
        finally { pushButton.disabled=false; }
    };
    pushButton.disabled=false;
}
pushButton.disabled=true;
setupPhone().catch(()=>{pushButton.textContent='الإشعارات غير متاحة هنا. جرّب تثبيت التطبيق.';});
