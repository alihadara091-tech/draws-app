import os

from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/usr/bin/chromium'),args=['--no-sandbox'])
 t=b.new_page(viewport={'width':360,'height':780})
 t.set_default_timeout(4000)
 errors=[]
 t.on('pageerror',lambda e: errors.append(str(e)))
 t.route('https://cdn.jsdelivr.net/**',lambda route:route.fulfill(content_type='application/javascript',body="""
 let settings={enabled:false,method:'iban'}, paused=false, session={user:{id:'admin'}}, authCallback;
 window.testControl={delayDetail:false,delayBuy:false,delayTickets:false};
 const draw={payment_mode:'demo',auto_draw_enabled:true,id:'abc',title:'sample',status:'open',ticket_price:50,max_tickets:50,product_id:'xyz'};
 window.supabase={createClient:()=>({
 auth:{onAuthStateChange(fn){authCallback=fn},getSession:async()=>({data:{session}}),signOut:async()=>{session=null;authCallback?.('SIGNED_OUT',null);return {}}},
 rpc:(name,args)=>{
   if(name==='get_payment_settings') return {data:settings};
   if(name==='set_payment_settings') {settings={enabled:args.p_enabled,method:args.p_method,recipient:args.p_recipient,destination:args.p_destination,permit_reference:args.p_permit_reference};return {};}
   if(name==='set_draw_payment_mode') {draw.payment_mode=args.p_mode;return {};}
   if(name==='get_draw_payment_option') return {data:{mode:draw.payment_mode,enabled:settings.enabled,method:settings.method,permit_reference:settings.permit_reference}};
   if(name==='buy_order_live') {testControl.liveMethod=args.p_method;return {data:[{ticket_number:5,reference:'test-ref',price:50}]}}
   if(name==='get_order_payment_details') return {data:{mode:'live',method:settings.method,recipient:settings.recipient,destination:settings.destination}};
   if(name==='get_auto_draw_paused') return {data:paused};
   if(name==='set_auto_draw_paused') {paused=args.p_paused;return {};}
   if(name==='set_draw_auto_enabled') {draw.auto_draw_enabled=args.p_enabled;return {};}
   if(name==='buy_order' && testControl.delayBuy){testControl.delayBuy=false;return new Promise(resolve=>testControl.releaseBuy=()=>resolve({data:[{ticket_number:99,reference:'stale',price:50}]}))}
   return {data:name==='buy_order'?[{ticket_number:1,reference:'ref',price:50}]:name==='draw_progress'?[{draw_id:'abc',sold:2}]:[]};},
 from:n=>({select(){return this},eq(){return this},in(){return this},single(){
   if(n==='draws' && testControl.delayDetail){testControl.delayDetail=false;return new Promise(resolve=>testControl.releaseDetail=()=>resolve({data:{...draw,title:'stale'}}))}
   return {data:n==='profiles'?{role:'admin'}:draw}},order(){
   if(n==='tickets' && testControl.delayTickets){testControl.delayTickets=false;return new Promise(resolve=>testControl.releaseTickets=()=>resolve({data:[{id:'old-ticket',ticket_number:456,status:'confirmed',price:50,draws:{title:'old account'}}]}))}
   return {data:n==='draws'?[draw]:n==='products'?[{id:'xyz',name:'test'}]:[]}}})
 })};
 """))
 t.goto('http://127.0.0.1:8080/')
 print(t.locator("body").inner_text())
 t.click('#winners')
 assert t.inner_text('#listing')=='الفائزون'
 t.click('#winners')
 # An old detail request must not overwrite the new detail view.
 t.evaluate('testControl.delayDetail=true')
 t.click('#draws-list .card')
 t.wait_for_function('typeof testControl.releaseDetail==="function"')
 t.click('#back-to-draws')
 t.click('#draws-list .card')
 t.wait_for_selector('#draw-title:has-text("sample")')
 t.evaluate('testControl.releaseDetail()')
 t.wait_for_timeout(100)
 assert t.inner_text('#draw-title')=='sample'
 # A pending demo order may finish after navigation, without changing the new screen.
 t.click('#buy-ticket-btn')
 t.fill('#sender-name','demo')
 t.evaluate('testControl.delayBuy=true')
 t.click('#confirm-buy-btn')
 t.wait_for_function('typeof testControl.releaseBuy==="function"')
 t.click('#cancel-buy-btn')
 t.wait_for_selector('#draw-title:has-text("sample")')
 t.evaluate('testControl.releaseBuy()')
 t.wait_for_timeout(100)
 assert t.locator('#back-after-buy').count()==0
 t.click('#back-to-draws')
 t.click('#draws-list .card')
 t.click('#buy-ticket-btn')
 t.fill('#quantity','3')
 assert t.evaluate("document.querySelector('#total').textContent.includes(new Intl.NumberFormat('ar',{style:'currency',currency:'TRY'}).format(150))")
 t.fill('#sender-name','demo')
 t.click('#confirm-buy-btn')
 t.click('#back-after-buy')
 t.click('#open-admin-btn')
 t.on('dialog',lambda d:d.accept())
 t.click('#auto-toggle')
 t.wait_for_selector('#auto-state:has-text("متوقف")')
 t.click('#auto-toggle')
 t.wait_for_selector('#auto-state:has-text("يعمل")')
 t.click('.draw-auto')
 t.wait_for_selector('.draw-auto:has-text("تفعيل")')
 t.click('.draw-auto')
 t.wait_for_selector('.draw-auto:has-text("إيقاف")')
 t.locator('#admin-screen summary').nth(1).click()
 t.select_option('#draw-id','abc')
 assert t.input_value('#price')=='50'
 assert t.evaluate('document.documentElement.scrollWidth<=360')
 # The administrator configures a fictional Kolay Adres. Only that method appears on the live mock.
 t.select_option('#payment-kind','kolay_adres')
 t.fill('#payment-recipient','TEST ACCOUNT')
 t.fill('#payment-destination','demo@example.invalid')
 t.fill('#payment-permit','TEST-ONLY')
 t.check('#payment-enabled')
 t.click('#payment-settings-form button')
 t.wait_for_selector('#payment-state:has-text("متاح")')
 t.get_by_role('button',name='اجعله حقيقياً').click()
 t.wait_for_selector('#admin-draws-list:has-text("نوع السحب: حقيقي")')
 t.click('#back-from-admin')
 t.click('#draws-list .card')
 t.click('#buy-ticket-btn')
 t.wait_for_selector('#payment-method')
 assert t.locator('#payment-method option').count()==1
 assert t.input_value('#payment-method')=='kolay_adres'
 t.fill('#sender-name','TEST SENDER')
 t.click('#confirm-buy-btn')
 t.wait_for_selector('#order-payment-info:has-text("demo@example.invalid")')
 assert t.evaluate('testControl.liveMethod')=='kolay_adres'
 assert t.evaluate('document.documentElement.scrollWidth<=360')
 t.click('#back-after-buy')
 t.evaluate('testControl.delayTickets=true')
 t.click('#open-tickets-btn')
 t.wait_for_function('typeof testControl.releaseTickets==="function"')
 t.click('#back-from-tickets')
 t.click('#logout-btn')
 t.wait_for_selector('#auth-screen:not(.hidden)')
 t.evaluate('testControl.releaseTickets()')
 t.wait_for_timeout(100)
 assert 'old account' not in t.locator('#my-tickets-list').inner_text()
 assert not errors, errors
 t.evaluate('navigator.serviceWorker.ready.then(()=>true)')
 t.reload()
 t.context.set_offline(True)
 t.goto('http://127.0.0.1:8080/')
 assert 'لا يوجد اتصال' in t.inner_text('body')
 print('UI PASS')
 b.close()
