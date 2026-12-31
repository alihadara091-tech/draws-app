async function uploadPhoto(file, bucket, path) {
    if (!file || !file.type.startsWith('image/') || file.size > 15*1024*1024)
        throw Error('اختر صورة لا تتجاوز 15 ميغابايت');
    const photo = await createImageBitmap(file);
    const scale = Math.min(1,1600/Math.max(photo.width,photo.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(photo.width*scale));
    canvas.height = Math.max(1,Math.round(photo.height*scale));
    canvas.getContext('2d').drawImage(photo,0,0,canvas.width,canvas.height);
    photo.close();
    const blob = await new Promise(done=>canvas.toBlob(done,'image/jpeg',0.83));
    if (!blob || blob.size>2097152) throw Error('اختر صورة أصغر');
    const {error} = await supabaseClient.storage.from(bucket).upload(path,blob,{contentType:'image/jpeg'});
    if (error && !(bucket==='draw-receipts' && String(error.statusCode)==='409')) throw error;
}
function action(parent,text,run) {
    const button = document.createElement('button');
    button.type='button';
    button.textContent=text;
    button.onclick=async()=>{
        button.disabled=true;
        try { await run(); } catch(e) { alert(e.message); }
        finally { button.disabled=false; }
    };
    parent.append(button);
}
function receipt(card,payment,editable,live=false) {
    if (payment.receipt_url) {
        action(card,'عرض الإيصال',async()=>{
            const {data,error}=await supabaseClient.storage.from('draw-receipts').download(payment.receipt_url);
            if(error) throw error;
            const img=new Image();
            img.alt='صورة الإيصال';
            img.onload=img.onerror=()=>URL.revokeObjectURL(img.src);
            img.src=URL.createObjectURL(data);
            card.append(img);
        });
    } else if(editable) {
        addLine(card,live?'أرفق إيصال التحويل الخاص بهذا الطلب فقط.':'استخدم صورة تجريبية فقط، دون بيانات مصرفية.');
        const input=document.createElement('input');
        input.type='file';
        input.accept='image/*';
        input.setAttribute('aria-label','صورة الإيصال');
        card.append(input);
        action(card,'رفع إيصال الطلب',async()=>{
            const id=payment.order_id;
            await uploadPhoto(input.files[0],'draw-receipts',currentUser.id+'/'+id+'.jpg');
            const {error}=await supabaseClient.rpc('attach_receipt',{p_order:id});
            if(error) throw error;
            await loadMyTickets();
        });
    }
}
async function adminList(kind) {
    if(currentProfile?.role!=='admin') return;
    const users=kind==='profiles';
    const box=$(kind);
    const version=generation;
    box.textContent='جارٍ التحميل…';
    const {data,error}=await supabaseClient.from(kind)
        .select(users?'id,full_name,role,purchasing_paused':'action,entity_type,created_at,entity_id')
        .order('created_at',{ascending:false}).limit(100);
    if(version!==generation) return;
    box.textContent=error?error.message:data.length?'':'لا توجد بيانات';
    for(const row of data || []) {
        const card=document.createElement('div');
        card.className='card';
        if(users) {
            addLine(card,(row.full_name || 'حساب')+' · '+row.id.slice(0,8));
            if(row.role==='admin') addLine(card,'المدير');
            else action(card,row.purchasing_paused?'استئناف الشراء':'إيقاف الشراء',async()=>{
                if(!confirm('تغيير صلاحية الشراء لهذا الحساب؟')) return;
                const {error}=await supabaseClient.rpc('pause_purchases',{p_user:row.id,p_paused:!row.purchasing_paused});
                if(error) throw error;
                await adminList(kind);
            });
        } else {
            addLine(card,new Date(row.created_at).toLocaleString('ar'));
            addLine(card,row.action+' · '+row.entity_type+' '+(row.entity_id||'').slice(0,8));
        }
        box.append(card);
    }
}
for(const kind of ['profiles','audit_log']) {
    const panel=$(kind).parentElement;
    panel.ontoggle=()=>{ if(panel.open) adminList(kind); };
}
$('winners').onclick=()=>{
    const active=$('winners').getAttribute('aria-pressed')!=='true';
    $('winners').setAttribute('aria-pressed',String(active));
    $('winners').textContent=active?'كل السحوبات':'الفائزون';
    $('listing').textContent=active?'الفائزون':'السحوبات والنتائج';
    loadDraws();
};
