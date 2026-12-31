// ============================================
// app.js - منطق التطبيق (مع تحسينات الفائز + قسائمي)
// ============================================

const cfg = window.APP_CONFIG;
const supabaseClient = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);

let currentUser = null;
let currentProfile = null;
let currentDraw = null;
let screenVersion = 0;
let generation = 0;
let visibleScreen = null;

const $ = (id) => document.getElementById(id);
const loadingEl = $('loading');
const authScreen = $('auth-screen');
const drawsScreen = $('draws-screen');
const detailScreen = $('draw-detail-screen');
const adminScreen = $('admin-screen');
const myTicketsScreen = $('my-tickets-screen');

const authForm = $('auth-form');
const emailInput = $('email');
const passwordInput = $('password');
const authSubmit = $('auth-submit');
const authError = $('auth-error');
const toggleText = $('toggle-text');
const toggleLink = $('toggle-auth-mode');

let authMode = 'login';

const ticketStatusLabels = {
    'pending_payment': '⏳ قيد المراجعة',
    'confirmed': '✅ مؤكدة',
    'rejected': '❌ مرفوضة',
    'cancelled': '🚫 ملغاة',
    'winner': '🏆 فائزة'
};

function showScreen(el) {
    screenVersion++;
    visibleScreen = el;
    [loadingEl, authScreen, drawsScreen, detailScreen, adminScreen, myTicketsScreen].forEach(s => s.classList.add('hidden'));
    el.classList.remove('hidden');
}

function viewIsCurrent(screen, version, view) {
    return generation === version && screenVersion === view && visibleScreen === screen;
}

function showError(msg) {
    authError.textContent = msg;
    authError.classList.remove('hidden');
}

function hideError() {
    authError.classList.add('hidden');
}

function available(draw) {
    return draw.status === 'open' && (!draw.draw_date || Date.parse(draw.draw_date) > Date.now());
}

toggleLink.addEventListener('click', (e) => {
    e.preventDefault();
    authMode = authMode === 'login' ? 'signup' : 'login';
    authSubmit.textContent = authMode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب';
    toggleText.textContent = authMode === 'login' ? 'ما عندك حساب؟' : 'عندك حساب؟';
    toggleLink.textContent = authMode === 'login' ? 'إنشاء حساب' : 'تسجيل الدخول';
    hideError();
});

authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideError();
    authSubmit.disabled = true;
    authSubmit.textContent = 'جاري...';

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    try {
        if (authMode === 'login') {
            const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) throw error;
        } else {
            const { error } = await supabaseClient.auth.signUp({ email, password });
            if (error) throw error;
            alert('تم إنشاء الحساب! تحقق من بريدك للتأكيد، ثم سجّل الدخول.');
            authMode = 'login';
            authSubmit.textContent = 'تسجيل الدخول';
            toggleText.textContent = 'ما عندك حساب؟';
            toggleLink.textContent = 'إنشاء حساب';
            authSubmit.disabled = false;
            return;
        }
    } catch (err) {
        showError(err.message || 'حدث خطأ');
    } finally {
        authSubmit.disabled = false;
        authSubmit.textContent = authMode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب';
    }
});

$('logout-btn').addEventListener('click', async () => {
    const button = $('logout-btn');
    if (button.disabled) return;
    button.disabled = true;
    // Invalidate views immediately, before waiting for network or push cleanup.
    generation++;
    showScreen(loadingEl);
    try {
        await unsubscribeDevice().catch(()=>{});
        const {error} = await supabaseClient.auth.signOut();
        if (error) throw error;
    } catch (error) {
        alert('تعذّر تسجيل الخروج. حاول مرة أخرى.');
    } finally {
        button.disabled = false;
        // Re-read the actual session, rather than assuming sign-out succeeded.
        await init();
    }
});

let drawsRequest = 0;
async function loadDraws() {
    const request = ++drawsRequest;
    const version = generation, view = screenVersion;
    const list = $('draws-list');
    const empty = $('draws-empty');
    list.innerHTML = '';
    empty.classList.add('hidden');

    empty.textContent=$('winners').getAttribute('aria-pressed')==='true'?'لم تُعلن نتائج بعد':'لا توجد سحوبات حالياً';
    const progress = supabaseClient.rpc('draw_progress');
    const { data, error } = await supabaseClient
        .from('draws')
        .select('products(name,image_url), id, title, description, ticket_price, max_tickets, draw_date, status, winner_ticket_number, winner_sender_name, payment_mode')
        .in('status', $('winners').getAttribute('aria-pressed')==='true' ? ['drawn'] : ['open', 'closed', 'drawn'])
        .order('created_at', { ascending: false });

    const counts = new Map(((await progress).data || []).map(row => [row.draw_id,row.sold]));
    if (request !== drawsRequest || !viewIsCurrent(drawsScreen, version, view)) return;
    if (error) {
        console.error(error);
        empty.textContent = 'خطأ: ' + (error.message || JSON.stringify(error));
        empty.classList.remove('hidden');
        return;
    }

    if (!data || data.length === 0) {
        empty.classList.remove('hidden');
        return;
    }

    data.forEach(draw => {
        const card = document.createElement('div');
        card.className = 'card';
        const isDrawn = draw.status === 'drawn';
        card.innerHTML = `
            <h3>${escapeText(draw.title)}</h3>
            <p>${escapeText(draw.description || '')}</p>
            <p>سعر القسيمة: ${escapeText(draw.ticket_price)} ₺</p>
            <p>الحالة: ${escapeText(labels[draw.status])}</p>
            <p>${draw.payment_mode==='live'?'سحب حقيقي':'سحب تجريبي'}</p>
            ${isDrawn ? `<p style="color:#fbbf24">🏆 الفائز: قسيمة #${escapeText(draw.winner_ticket_number || '؟')} - ${escapeText(draw.winner_sender_name || '؟')}</p>` : ''}
        `;
        decorate(card,draw,counts.get(draw.id));
        card.addEventListener('click', () => openDrawDetail(draw.id));
        list.appendChild(card);
    });
    countdown();
}

async function openDrawDetail(drawId) {
    showScreen(detailScreen);
    const version = generation, view = screenVersion;
    $('draw-title').textContent = 'جاري التحميل...';
    $('draw-detail-content').innerHTML = '';

    const { data, error } = await supabaseClient
        .from('draws')
        .select('*')
        .eq('id', drawId)
        .single();

    if (!viewIsCurrent(detailScreen, version, view)) return;
    if (error) {
        $('draw-detail-content').textContent = 'خطأ: ' + error.message;
        return;
    }

    currentDraw = data;
    const live = data.payment_mode === 'live';
    const canBuy = available(data);
    const isDrawn = data.status === 'drawn';

    $('draw-title').textContent = data.title;
    $('draw-detail-content').innerHTML = `
        <div class="card">
            <h3>${escapeText(data.title)}</h3>
            <p>${escapeText(data.description || '')}</p>
            <p>سعر القسيمة: ${escapeText(data.ticket_price)} ₺</p>
            <p>الحد الأقصى للقسائم: ${escapeText(data.max_tickets || 'غير محدود')}</p>
            <p>تاريخ السحب: ${escapeText(data.draw_date ? new Date(data.draw_date).toLocaleString("ar") : 'غير محدد')}</p>
            <p>الجائزة: ${escapeText(data.prize_description || 'غير محددة')}</p>
            <p>الحالة: ${escapeText(labels[data.status])}</p>
            ${isDrawn ? `
                <div class="success-box" style="margin-top:12px">
                    <strong>🏆 الفائز</strong>
                    <p>رقم القسيمة: ${escapeText(data.winner_ticket_number || 'غير محدد')}</p>
                    <p>الاسم: ${escapeText(data.winner_sender_name || 'غير محدد')}</p>
                </div>
            ` : ''}
            <p>${live?'سحب حقيقي بفائز واحد':'سحب تجريبي · دون تحويلات حقيقية'}</p>
            ${canBuy ? `<button id="buy-ticket-btn" class="btn-primary">${live?'إنشاء طلب قسيمة':'تجربة شراء قسيمة'}</button>` : ''}
        </div>
    `;

    if (canBuy) {
        $('buy-ticket-btn').addEventListener('click', () => showBuyForm(data));
    }
}

async function showBuyForm(draw) {
    // A form instance owns its own idempotency key and pending response.
    showScreen(detailScreen);
    const version = generation, view = screenVersion;
    const orderId=crypto.randomUUID();
    const live = draw.payment_mode === 'live';
    let option = null;
    if(live) {
        $('draw-detail-content').textContent='جارٍ التحقق من طريقة التحويل…';
        const {data,error}=await supabaseClient.rpc('get_draw_payment_option',{p_draw:draw.id});
        if(!viewIsCurrent(detailScreen,version,view)) return;
        if(error || data?.mode!=='live' || data?.enabled!==true || !['iban','kolay_adres'].includes(data.method)) {
            $('draw-detail-content').textContent='استقبال الطلبات الحقيقية غير متاح حالياً.'; return;
        }
        option=data;
    }
    $('draw-title').textContent = live ? 'إنشاء طلب قسيمة' : 'تجربة شراء قسيمة';
    $('draw-detail-content').innerHTML = `
        <div class="card">
            <h3>${escapeText(draw.title)}</h3>
            <p>سعر القسيمة: ${escapeText(draw.ticket_price)} ₺</p>

            <div class="section">
                <label>عدد القسائم<input id="quantity" type="number" min="1" max="20" step="1" required value="1"></label>
                <p id="total" aria-live="polite"></p>
                <label>اسم المُحوِّل</label>
                <input type="text" id="sender-name" placeholder="${live?'الاسم المطابق للتحويل':'اكتب اسماً تجريبياً'}" maxlength="160" required>
            </div>

            <div class="section">
                <label>طريقة الدفع</label>
                <select id="payment-method">
                    ${live?`<option value="${escapeText(option.method)}">${methodName(option.method)}</option>`:'<option value="kolay_adres">Kolay Adres</option><option value="iban">IBAN</option>'}
                </select>
            </div>

            <div class="section">
                <label>ملاحظة (اختياري)</label>
                <textarea id="transfer-note" placeholder="أي ملاحظة للتحويل"></textarea>
            </div>

            ${live?`<p>يدفع المشاركون مقابل فرصة الفوز بجائزة واحدة؛ لا يحصل جميع المشاركين على جائزة.</p><p>مرجع التصريح: ${escapeText(option.permit_reference)}</p>`:''}
            <button id="confirm-buy-btn" class="btn-primary">${live?'تسجيل الطلب':'إنشاء قسيمة تجريبية'}</button>
            <button id="cancel-buy-btn" class="btn-secondary" style="margin-top:8px;width:100%">إلغاء</button>
        </div>
    `;

    const qty=$('quantity');
    qty.oninput=()=>{ $('total').textContent=qty.validity.valid?'الإجمالي '+currency.format(qty.valueAsNumber*draw.ticket_price):'اختر من 1 إلى 20'; };
    qty.oninput();
    $('cancel-buy-btn').addEventListener('click', () => {
        openDrawDetail(draw.id);
    });

    $('confirm-buy-btn').addEventListener('click', async () => {
        if (!qty.reportValidity()) return;
        const senderName = $('sender-name').value.trim();
        const method = $('payment-method').value;
        const note = $('transfer-note').value.trim();

        if (!senderName) {
            alert('الرجاء إدخال اسم المُحوِّل');
            return;
        }

        const button = $('confirm-buy-btn');
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = 'جاري...';

        try {
            if (!available(draw)) throw new Error('انتهى موعد الشراء');
            const {data: items, error} = await supabaseClient.rpc(live?'buy_order_live':'buy_order', {
                p_quantity:qty.valueAsNumber,p_order:orderId,
                p_draw: draw.id, p_sender: senderName, p_method: method, p_note: note || null
            });
            if (!viewIsCurrent(detailScreen, version, view)) return;
            if (error) throw error;
            if (!Array.isArray(items) || !items.length) throw Error('لم يتم تأكيد الطلب. راجع قسائمي قبل إعادة المحاولة.');
            let details={mode:'demo'};
            if(live) {
                try { details=await orderPaymentDetails(orderId); }
                catch { details={mode:'unavailable'}; }
                if(!viewIsCurrent(detailScreen,version,view)) return;
            }
            showPaymentInfo(items,details);
        } catch (err) {
            if (!viewIsCurrent(detailScreen, version, view)) return;
            alert('خطأ: ' + (err.message || JSON.stringify(err)));
            button.disabled = false;
            button.textContent = live?'تسجيل الطلب':'إنشاء قسيمة تجريبية';
        }
    });
}

function showPaymentInfo(items,details={mode:'demo'}) {
    const reference=items[0].reference;
    const total=items.reduce((sum,item)=>sum+Math.round(item.price*100),0)/100;
    $('draw-detail-content').innerHTML = `
        <div class="card">
            <div class="success-box">
                <strong>✅ تم تسجيل الطلب</strong>
                <p>أرقام القسائم: ${escapeText(items.map(i=>i.ticket_number).join("، "))}</p>
                <p>المرجع: <strong>${escapeText(reference)}</strong></p>
            </div>

            <div class="info-box" id="order-payment-info">
                <strong>معلومات الدفع</strong>
                ${details.mode==='demo'?'<p>التجربة فقط. لا ترسل أي مبالغ.</p>':details.mode==='unavailable'?'<p>تم تسجيل الطلب. بيانات التحويل غير متاحة الآن؛ راجع قسائمي قبل التحويل.</p>':''}
                <p>الإجمالي: ${currency.format(total)}</p>
            </div>


            <button id="receipt-go">قسائمي ورفع الإيصال</button>
            <button id="back-after-buy" class="btn-secondary" style="margin-top:12px;width:100%">رجوع للسحوبات</button>
        </div>
    `;

    if(details.mode==='live') appendPaymentDestination($('order-payment-info'),details,reference);
    $('receipt-go').onclick=()=>$('open-tickets-btn').click();
    $('back-after-buy').addEventListener('click', () => {
        showScreen(drawsScreen);
        loadDraws();
    });
}

// ============================================
// صفحة "قسائمي"
// ============================================

$('open-tickets-btn').addEventListener('click', () => {
    showScreen(myTicketsScreen);
    loadMyTickets();
});

$('back-from-tickets').addEventListener('click', () => {
    showScreen(drawsScreen);
    loadDraws();
});

let ticketsRequest = 0;
async function loadMyTickets() {
    if (!currentUser) return;
    const request = ++ticketsRequest, version = generation, view = screenVersion;
    const userId = currentUser.id;
    const list = $('my-tickets-list');
    const empty = $('my-tickets-empty');
    list.innerHTML = '';
    empty.classList.add('hidden');

    const { data, error } = await supabaseClient
        .from('tickets')
        .select(`
            id, ticket_number, status, price, payment_reference, created_at,
            payments(order_id,reference,receipt_url),
            draws!tickets_draw_id_fkey(id, title, status, payment_mode)
        `)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

    if (request !== ticketsRequest || !viewIsCurrent(myTicketsScreen, version, view)) return;
    if (error) {
        empty.textContent = 'خطأ: ' + (error.message || JSON.stringify(error));
        empty.classList.remove('hidden');
        return;
    }

    if (!data || data.length === 0) {
        empty.classList.remove('hidden');
        return;
    }

    const shown=new Set();
    data.forEach(ticket => {
        const payment=ticket.payments?.[0];
        if(payment) ticket.payment_reference=payment.reference;
        const card = document.createElement('div');
        card.className = 'card';
        const draw = ticket.draws || {};
        card.innerHTML = `
            <h3>قسيمة #${escapeText(ticket.ticket_number)}</h3>
            <p>السحب: ${escapeText(draw.title || 'غير محدد')}</p>
            <p>${draw.payment_mode==='live'?'قسيمة حقيقية':'قسيمة تجريبية'}</p>
            <p>السعر: ${escapeText(ticket.price)} ₺</p>
            <p>الحالة: ${escapeText(ticketStatusLabels[ticket.status] || ticket.status)}</p>
            ${ticket.payment_reference ? `<p>المرجع: ${escapeText(ticket.payment_reference)}</p>` : ''}
        `;
        if(payment && !shown.has(payment.order_id)) {
            shown.add(payment.order_id);
            const live = draw.payment_mode==='live';
            if(live && ticket.status==='pending_payment') {
                const total=data.filter(t=>t.payments?.[0]?.order_id===payment.order_id).reduce((sum,t)=>sum+Math.round(Number(t.price)*100),0)/100;
                addLine(card,'إجمالي الطلب: '+currency.format(total));
                action(card,'عرض بيانات التحويل',async()=>{
                    const details=await orderPaymentDetails(payment.order_id);
                    if(!viewIsCurrent(myTicketsScreen,version,view)) return;
                    const existing=card.querySelector('.saved-payment-info');
                    if(existing) existing.remove();
                    const info=document.createElement('div'); info.className='saved-payment-info';
                    appendPaymentDestination(info,details,payment.reference); card.append(info);
                });
            }
            receipt(card,payment,ticket.status==='pending_payment',live);
        }
        list.appendChild(card);
    });
}

// ============================================
// لوحة المدير
// ============================================

$('open-admin-btn').addEventListener('click', () => {
    if (currentProfile?.role !== 'admin') return;
    showScreen(adminScreen);
    loadAdminPanel();
});

$('back-from-admin').addEventListener('click', () => {
    showScreen(drawsScreen);
    loadDraws();
});

async function loadAdminPanel() {
    await Promise.all([loadAutoState(),loadPaymentSettings(),catalog(),loadPendingPayments(),loadAdminDraws()]);
}

let pendingRequest = 0;
async function loadPendingPayments() {
    if (currentProfile?.role !== 'admin') return;
    const request = ++pendingRequest, view = screenVersion;
    const list = $('pending-payments-list');
    const empty = $('pending-payments-empty');
    list.innerHTML = '';
    empty.classList.add('hidden');

    const version=generation;
    const {data,error}=await supabaseClient.rpc('pending_orders_with_mode');
    if(request!==pendingRequest || !viewIsCurrent(adminScreen, version, view)) return;

    if (error) {
        empty.textContent = 'خطأ: ' + (error.message || JSON.stringify(error));
        empty.classList.remove('hidden');
        return;
    }

    if (!data || data.length === 0) {
        empty.classList.remove('hidden');
        return;
    }

    data.forEach(payment => {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
            <h3>دفعة #${escapeText(payment.order_id.slice(0, 8))}</h3>
            <p>${payment.payment_mode==='live'?'طلب حقيقي':'طلب تجريبي'}</p>
            <p>المبلغ: ${escapeText(payment.amount)} ${escapeText(payment.currency)}</p>
            <p>الطريقة: ${escapeText(payment.method)}</p>
            <p>المرجع: ${escapeText(payment.reference || 'غير محدد')}</p>
            <p>اسم المُحوِّل: ${escapeText(payment.sender_name || 'غير محدد')}</p>
            <p>${escapeText(payment.title)}</p>
            <p>القسائم: ${escapeText(payment.numbers.join("، "))}</p>
            <div style="display:flex;gap:8px;margin-top:8px">
                <button class="btn-primary" data-action="confirm" data-payment="${escapeText(payment.order_id)}" style="flex:1">تأكيد</button>
                <button class="btn-secondary" data-action="reject" data-payment="${escapeText(payment.order_id)}" style="flex:1">رفض</button>
            </div>
        `;
        receipt(card,payment,false);
        list.appendChild(card);
    });

    document.querySelectorAll('[data-action="confirm"]').forEach(btn => {
        btn.addEventListener('click', async () => {
            btn.disabled = true;
            btn.textContent = '...';
            const paymentId = btn.dataset.payment;
            if(!confirm('إذا كان الطلب حقيقياً، تأكد من وصول التحويل المصرفي فعلاً. تأكيد إجمالي الطلب وكل قسائمه؟')) { btn.disabled=false; btn.textContent='تأكيد'; return; }

            const { error } = await supabaseClient.rpc('review_order', {
                p_order: paymentId,p_confirm:true,p_reason:null
            });

            if (error) {
                alert('خطأ: ' + error.message);
                btn.disabled = false;
                btn.textContent = 'تأكيد';
                return;
            }

            await loadPendingPayments();
            if ($('report').open) loadReport();
        });
    });

    document.querySelectorAll('[data-action="reject"]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const reason = prompt('سبب رفض الطلب كاملاً (اختياري)');
            if(reason===null) return;
            btn.disabled = true;
            btn.textContent = '...';
            const paymentId = btn.dataset.payment;

            const { error } = await supabaseClient.rpc('review_order', {
                p_order: paymentId,p_confirm:false,
                p_reason: reason
            });

            if (error) {
                alert('خطأ: ' + error.message);
                btn.disabled = false;
                btn.textContent = 'رفض';
                return;
            }

            await loadPendingPayments();
            if ($('report').open) loadReport();
        });
    });
}

let stateRequest = 0;
async function loadAutoState() {
    const request = ++stateRequest;
    const version = generation;
    const button = $('auto-toggle');
    const state = $('auto-state');
    button.disabled = true;
    button.textContent = 'جارٍ التحقق…';
    state.textContent = '';
    const {data: paused, error} = await supabaseClient.rpc('get_auto_draw_paused');
    if (version !== generation || request !== stateRequest) return;
    button.disabled = false;
    if (error || typeof paused !== 'boolean') {
        state.textContent = 'تعذّر التحقق من حالة السحب التلقائي';
        button.textContent = 'إعادة المحاولة';
        button.onclick = loadAutoState;
        return;
    }
    state.textContent = paused ? 'متوقف لجميع السحوبات' : 'يعمل حسب إعداد كل سحب';
    button.textContent = paused ? 'استئناف السحب التلقائي' : 'إيقاف السحب التلقائي للجميع';
    button.onclick = async () => {
        if (!confirm(paused ? 'استئناف الجدولة؟ قد تُجرى السحوبات المستحقة في الدقيقة القادمة.' :
            'إيقاف التنفيذ التلقائي لجميع السحوبات؟')) return;
        button.disabled = true;
        const result = await supabaseClient.rpc('set_auto_draw_paused',{p_paused:!paused});
        if (version !== generation) return;
        if (result.error) alert(result.error.message);
        await loadAutoState();
    };
}

function addDrawControl(card, draw) {
    const enabled = draw.auto_draw_enabled;
    if (typeof enabled !== 'boolean') return;
    const button = document.createElement('button');
    button.className = 'btn-secondary draw-auto';
    button.textContent = enabled ? 'إيقاف التلقائي لهذا السحب' : 'تفعيل التلقائي لهذا السحب';
    button.onclick = async () => {
        if (!confirm(button.textContent + '؟ ' + draw.title +
            (enabled ? '' : ' • قد يُنفذ السحب المستحق في الدقيقة القادمة إذا كانت الجدولة العامة تعمل.'))) return;
        button.disabled = true;
        const version = generation;
        const {error} = await supabaseClient.rpc('set_draw_auto_enabled',{
            p_draw_id:draw.id, p_enabled:!enabled
        });
        if (version !== generation) return;
        if (error) alert(error.message);
        await loadAdminDraws();
    };
    addLine(card,enabled ? 'إعداد هذا السحب: مفعّل' : 'إعداد هذا السحب: متوقف');
    card.append(button);
}

let adminDrawRequest = 0;
async function loadAdminDraws() {
    const request = ++adminDrawRequest;
    const version = generation;
    const list = $('admin-draws-list');
    list.innerHTML = '';

    const { data, error } = await supabaseClient
        .from('draws')
        .select('*')
        .order('created_at', { ascending: false });

    if (request !== adminDrawRequest || version !== generation) return;
    if (error) {
        list.textContent = 'خطأ: ' + error.message;
        return;
    }

    drawOptions(data || []);
    if (!data || data.length === 0) {
        list.innerHTML = '<p class="empty">لا توجد سحوبات</p>';
        return;
    }

    data.forEach(draw => {
        const card = document.createElement('div');
        card.className = 'card';
        const canDraw = draw.status === 'open' || draw.status === 'closed';
        const isDrawn = draw.status === 'drawn';
        card.innerHTML = `
            <h3>${escapeText(draw.title)}</h3>
            <p>الحالة: ${escapeText(labels[draw.status])}</p>
            <p>سعر القسيمة: ${escapeText(draw.ticket_price)} ₺</p>
            ${isDrawn ? `<p style="color:#fbbf24">🏆 الفائز: قسيمة #${escapeText(draw.winner_ticket_number || '؟')} - ${escapeText(draw.winner_sender_name || '؟')}</p>` : ''}
            ${canDraw ? `<button class="btn-primary" data-draw="${escapeText(draw.id)}" style="margin-top:8px">إجراء السحب</button>` : ''}
        `;
        if (canDraw || draw.status === 'draft') addDrawControl(card,draw);
        addPaymentModeControl(card,draw);
        list.appendChild(card);
    });

    document.querySelectorAll('[data-draw]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!confirm('هل أنت متأكد من إجراء السحب؟')) return;
            btn.disabled = true;
            btn.textContent = '...';

            const drawId = btn.dataset.draw;

            const { data: winnerId, error } = await supabaseClient.rpc('draw_winner', {
                p_draw_id: drawId
            });

            if (error) {
                alert('خطأ: ' + error.message);
                btn.disabled = false;
                btn.textContent = 'إجراء السحب';
                return;
            }

            alert('تم اختيار الفائز. يظهر رقم القسيمة في بطاقة السحب.');
            await loadAdminDraws();
        });
    });
}

// ============================================

$('back-to-draws').addEventListener('click', () => {
    showScreen(drawsScreen);
    loadDraws();
});

function escapeText(value) {
    const span = document.createElement('span');
    span.textContent = value ?? '';
    return span.innerHTML.replaceAll('"', '&quot;');
}

async function init() {
    const version = ++generation;
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (generation !== version) return;
    currentProfile = null;
    currentUser = null;
    $('open-admin-btn').classList.add('hidden');
    for (const id of ['profiles','audit_log','messages','totals','cost-draw','pending-payments-list','admin-draws-list','my-tickets-list','draw-detail-content']) $(id).replaceChildren();
    $('payment-settings-form').reset();
    $('payment-settings-form').hidden = true;
    $('expense').hidden = true;
    $('report').open = $('inbox').open = false;
    authForm.reset();
    $('expense').reset();
    $('broadcast').reset();
    if (!session) {
        showScreen(authScreen);
        return;
    }

    currentUser = session.user;

    const { data: profile } = await supabaseClient
        .from('profiles')
        .select('*')
        .eq('id', currentUser.id)
        .single();

    if (version !== generation) return;
    currentProfile = profile;

    if (profile && profile.role === 'admin') {
        $('open-admin-btn').classList.remove('hidden');
    } else {
        $('open-admin-btn').classList.add('hidden');
    }

    if(new URLSearchParams(location.search).has('inbox')) {
        $('inbox').open=true;
        history.replaceState(null,'',location.pathname);
    }
    showScreen(drawsScreen);
    loadDraws();
}

supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && session?.user.id !== currentUser?.id)) {
        generation++; // Reject stale responses before the deferred session reload.
        showScreen(loadingEl);
        setTimeout(init, 0);
    }
});
