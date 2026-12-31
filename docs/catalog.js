const labels = {draft:'مسودة',open:'مفتوح',closed:'مغلق',drawn:'اكتمل السحب',cancelled:'ملغى'};
function countdown() {
    document.querySelectorAll('[data-end]').forEach(el => {
        const minutes = Math.ceil((Date.parse(el.dataset.end)-Date.now())/60000);
        el.textContent = minutes > 0 ? 'متبقّي ' + Math.floor(minutes/1440) + ' يوم و' +
            Math.floor(minutes%1440/60) + ' ساعة و' + minutes%60 + ' دقيقة' : 'انتهى وقت الشراء';
    });
}
setInterval(countdown, 30000);
function decorate(card,draw,sold) {
    if (draw.products?.image_url?.startsWith('https://')) {
        const img = new Image();
        img.alt = draw.products.name;
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => img.remove();
        img.src = draw.products.image_url;
        card.prepend(img);
    }
    if (draw.status === 'open' && draw.draw_date) {
        const time = document.createElement('time');
        time.dataset.end = draw.draw_date;
        card.append(time);
    }
    if (sold != null && draw.max_tickets) {
        const progress = document.createElement('progress');
        progress.max = draw.max_tickets;
        progress.value = sold;
        progress.setAttribute('aria-label','القسائم المؤكدة');
        card.append(progress);
        addLine(card,'القسائم المؤكدة '+sold+' من '+draw.max_tickets);
    }
    card.tabIndex = 0;
    card.setAttribute('role','button');
    card.onkeydown = e => {
        if (['Enter',' '].includes(e.key)) { e.preventDefault(); card.click(); }
    };
}
let products = [], draws = [];
const productForm = $('product-form'), drawForm = $('draw-form');
async function catalog() {
    const version = generation;
    const {data,error} = await supabaseClient.from('products').select('*').order('name');
    if (version !== generation) return;
    if (error) return alert(error.message);
    products = data;
    $('product-id').replaceChildren(new Option('منتج جديد',''));
    $('linked').replaceChildren(new Option('اختر المنتج',''));
    products.forEach(p => {
        $('product-id').add(new Option(p.name,p.id));
        $('linked').add(new Option(p.name,p.id));
    });
    $('product-id').onchange();
    $('draw-id').onchange();
}
$('product-id').onchange = () => {
    $('photo').value = '';
    const p = products.find(item => item.id === $('product-id').value);
    $('name').value = p?.name ?? '';
    $('description-product').value = p?.description ?? '';
    $('image-url').value = p?.image_url ?? '';
    $('active').checked = p?.active ?? true;
};
function drawOptions(items) {
    draws = items;
    $('draw-id').replaceChildren(new Option('سحب جديد',''));
    draws.filter(d => ['open','closed','draft'].includes(d.status))
        .forEach(d => $('draw-id').add(new Option(d.title,d.id)));
    $('draw-id').onchange();
}
$('draw-id').onchange = () => {
    const d = draws.find(item => item.id === $('draw-id').value);
    $('linked').disabled = !!d;
    $('linked').value = d?.product_id ?? '';
    $('title').value = d?.title ?? '';
    $('price').value = d?.ticket_price ?? '';
    $('capacity').value = d?.max_tickets ?? '';
    $('prize').value = d?.prize_description ?? '';
    $("deadline").dataset.original = d?.draw_date || "";
    const date = d?.draw_date && new Date(d.draw_date);
    $('deadline').value = date ? new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16) : '';
    $("deadline").dataset.initial = $("deadline").value;
    $('state').disabled = !d;
    $('state').value = d?.status ?? 'draft';
};
function handleSave(form,save) {
    form.onsubmit = async e => {
        e.preventDefault();
        const button = form.querySelector('button');
        if (button.disabled || !confirm('حفظ التغييرات؟')) return;
        button.disabled = true;
        try {
            const {error} = await save();
            if (error) return alert(error.message);
            await Promise.all([catalog(),loadAdminDraws()]);
            alert('تم الحفظ');
        } finally { button.disabled = false; }
    };
}
handleSave(productForm,async () => {
    if ($('photo').files.length) {
        const path=crypto.randomUUID()+'.jpg';
        try { await uploadPhoto($('photo').files[0],'draw-products',path); }
        catch(error) { return {error}; }
        $('image-url').value=supabaseClient.storage.from('draw-products').getPublicUrl(path).data.publicUrl;
        $('photo').value='';
    }
    const id = $('product-id').value;
    const row = {name:$('name').value.trim(),description:$('description-product').value,
        image_url:$('image-url').value || null,active:$('active').checked};
    const table = supabaseClient.from('products');
    return id ? table.update(row).eq('id',id) : table.insert(row);
});
handleSave(drawForm,() => {
    const id = $('draw-id').value;
    const title = $('title').value.trim(), price = Number($('price').value);
    const limit = Number($('capacity').value) || null, prize = $('prize').value || null;
    const date = $('deadline').value === $('deadline').dataset.initial ? ($('deadline').dataset.original || null) : $('deadline').value ? new Date($('deadline').value).toISOString() : null;
    if (id) return supabaseClient.rpc('manage_draw',{p_id:id,p_title:title,p_status:$('state').value,
        p_price:price,p_limit:limit,p_prize:prize,p_date:date});
    return supabaseClient.from('draws').insert({product_id:$('linked').value,title,ticket_price:price,
        max_tickets:limit,draw_date:date,prize_description:prize,created_by:currentUser.id});
});

init();
