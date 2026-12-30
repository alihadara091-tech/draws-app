function addLine(parent, text) {
    const line = document.createElement('p');
    line.textContent = text;
    parent.append(line);
}

$('inbox').ontoggle = async () => {
    if (!$('inbox').open || !currentUser) return;
    const version = generation;
    const box = $('messages');
    box.textContent = 'جارٍ التحميل…';
    const {data,error} = await supabaseClient.from('notifications')
        .select('body,created_at').order('id',{ascending:false}).limit(30);
    if (version !== generation) return;
    box.textContent = error ? 'تعذّر تحميل الإشعارات' : data.length ? '' : 'لا توجد إشعارات';
    data?.forEach(row => addLine(box, new Date(row.created_at).toLocaleString('ar') + ' · ' + row.body));
};

const currency = new Intl.NumberFormat('ar', {style:'currency', currency:'TRY'});
let reportRequest = 0;
async function loadReport() {
    if (!$('report').open || currentProfile?.role !== 'admin') return;
    const version = generation;
    const request = ++reportRequest;
    const box = $('totals');
    $('expense').hidden = true;
    box.textContent = 'جارٍ التحميل…';
    const {data,error} = await supabaseClient.rpc('finance_report');
    if (version !== generation || request !== reportRequest) return;
    box.textContent = error ? 'تعذّر تحميل التقرير' : data.length ? '' : 'لا توجد سحوبات';
    if (error || !data.length) return;
    const select = $('cost-draw');
    select.replaceChildren(new Option('اختر السحب',''));
    for (const row of data) {
        select.add(new Option(row.title,row.draw_id));
        addLine(box, row.title + ' · الإيرادات ' + currency.format(row.revenue)
            + ' · المصاريف ' + currency.format(row.costs) + ' · الربح ' + currency.format(row.profit));
    }
    $('expense').hidden = false;
}
$('report').ontoggle = loadReport;

function adminForm(id, question, save) {
    const form = $(id);
    form.onsubmit = async event => {
        event.preventDefault();
        const button = form.querySelector('button');
        if (button.disabled || currentProfile?.role !== 'admin' || !confirm(question)) return;
        button.disabled = true;
        const version = generation;
        try {
            const {error} = await save();
            if (version !== generation) return;
            if (error) return alert('تعذّر الحفظ، تحقق من الاتصال وإعدادات قاعدة البيانات');
            form.reset();
            if (id === 'expense') await loadReport();
            else alert('تم إرسال الإشعار');
        } finally {
            button.disabled = false;
        }
    };
}
adminForm('broadcast','إرسال الإشعار لكل المستخدمين؟', () =>
    supabaseClient.rpc('broadcast_message',{message:$('message').value.trim()}));
adminForm('expense','تأكيد تسجيل المصروف؟', () =>
    supabaseClient.from('draw_expenses').insert({
        draw_id:$('cost-draw').value, description:$('description').value.trim(), amount:$('amount').value
    }));
