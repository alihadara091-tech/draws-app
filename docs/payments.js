// Payment destinations are read from the backend, never from public source files.
const paymentSettingsForm = $('payment-settings-form');
const methodName = method => method === 'iban' ? 'IBAN' : 'Kolay Adres';
let paymentSettingsRequest = 0;
async function loadPaymentSettings() {
    if(currentProfile?.role !== 'admin') return;
    const version = generation, request = ++paymentSettingsRequest;
    const state = $('payment-state');
    paymentSettingsForm.hidden = true;
    state.textContent = 'جارٍ التحقق…';
    try {
        const {data,error} = await supabaseClient.rpc('get_payment_settings');
        if(version !== generation || request !== paymentSettingsRequest) return;
        if(error || !data || typeof data.enabled !== 'boolean') throw Error('تعذّر تحميل إعدادات التحويل');
        $('payment-kind').value = data.method || 'iban';
        $('payment-recipient').value = data.recipient || '';
        $('payment-destination').value = data.destination || '';
        $('payment-permit').value = data.permit_reference || '';
        $('payment-enabled').checked = data.enabled;
        state.textContent = data.enabled ? 'استقبال الطلبات الحقيقية متاح للسحوبات المفعّلة' : 'استقبال الطلبات الحقيقية متوقف';
        paymentSettingsForm.hidden = false;
    } catch(error) {
        if(version === generation && request === paymentSettingsRequest) state.textContent = error.message;
    }
}
paymentSettingsForm.onsubmit = async event => {
    event.preventDefault();
    if(currentProfile?.role !== 'admin') return;
    const button = paymentSettingsForm.querySelector('button');
    if(button.disabled || !confirm('حفظ إعدادات التحويل؟ لن تتغير بيانات الطلبات السابقة.')) return;
    button.disabled = true;
    const version = generation;
    try {
        const {error} = await supabaseClient.rpc('set_payment_settings',{
            p_enabled:$('payment-enabled').checked,p_method:$('payment-kind').value,
            p_recipient:$('payment-recipient').value,p_destination:$('payment-destination').value,
            p_permit_reference:$('payment-permit').value
        });
        if(version !== generation) return;
        if(error) throw error;
        await loadPaymentSettings();
    } catch(error) { if(version === generation) alert(error.message); }
    finally {button.disabled = false;}
};
function addPaymentModeControl(card, draw) {
    if(!['demo','live'].includes(draw.payment_mode)) return;
    addLine(card, draw.payment_mode === 'live' ? 'نوع السحب: حقيقي' : 'نوع السحب: تجريبي');
    if(!['draft','open','closed'].includes(draw.status)) return;
    action(card,draw.payment_mode === 'live' ? 'اجعله تجريبياً' : 'اجعله حقيقياً',async()=>{
        const mode = draw.payment_mode === 'live' ? 'demo':'live';
        if(!confirm('تغيير نوع هذا السحب؟ لا يمكن تغيير النوع بعد إنشاء أي قسيمة.')) return;
        const {error}=await supabaseClient.rpc('set_draw_payment_mode',{p_draw:draw.id,p_mode:mode});
        if(error) throw error;
        await loadAdminDraws();
    });
}
async function orderPaymentDetails(orderId) {
    const {data,error}=await supabaseClient.rpc('get_order_payment_details',{p_order:orderId});
    if(error || !data || !['demo','live'].includes(data.mode)) throw Error('تعذّر تحميل بيانات التحويل. راجع قسائمي لاحقاً.');
    return data;
}
function appendPaymentDestination(parent,details,reference) {
    if(details.mode !== 'live' || !details.destination || !details.recipient) return;
    addLine(parent,'صاحب الحساب: '+details.recipient);
    addLine(parent,'الطريقة: '+methodName(details.method));
    const destination=document.createElement('p');
    destination.className='bank-destination'; destination.textContent=details.destination;
    parent.append(destination);
    action(parent,'نسخ بيانات التحويل',()=>navigator.clipboard.writeText(details.destination));
    if(reference) action(parent,'نسخ مرجع الطلب',()=>navigator.clipboard.writeText(reference));
    addLine(parent,'راجع المستفيد والمبلغ قبل التحويل، ثم أرفق الإيصال. تأكيد الطلب بعد مراجعة وصول التحويل.');
}
