
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 t=b.new_page(viewport={'width':360,'height':780})
 t.set_default_timeout(4000)
 t.on('pageerror',lambda e: print('ERROR',e))
 t.route('https://cdn.jsdelivr.net/**',lambda route:route.fulfill(content_type='application/javascript',body="""
 let paused=false;
 const draw={auto_draw_enabled:true,id:'abc',title:'sample',status:'open',ticket_price:50,max_tickets:50,product_id:'xyz'};
 window.supabase={createClient:()=>({
 auth:{onAuthStateChange(){},getSession:async()=>({data:{session:{user:{id:'admin'}}}})},
 rpc:(name,args)=>{
   if(name==='get_auto_draw_paused') return {data:paused};
   if(name==='set_auto_draw_paused') {paused=args.p_paused;return {};}
   if(name==='set_draw_auto_enabled') {draw.auto_draw_enabled=args.p_enabled;return {};}
   return {data:name==='buy_order'?[{ticket_number:1,reference:'ref',price:50}]:name==='draw_progress'?[{draw_id:'abc',sold:2}]:[]};},
 from:n=>({select(){return this},eq(){return this},in(){return this},single(){return {data:n==='profiles'?{role:'admin'}:draw}},order(){return {data:n==='draws'?[draw]:n==='products'?[{id:'xyz',name:'test'}]:[]}}})
 })};
 """))
 t.goto('http://127.0.0.1:8080/')
 print(t.locator("body").inner_text())
 t.click('#winners')
 assert t.inner_text('#listing')=='الفائزون'
 t.click('#winners')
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
 t.evaluate('navigator.serviceWorker.ready.then(()=>true)')
 t.reload()
 t.context.set_offline(True)
 t.goto('http://127.0.0.1:8080/')
 assert 'لا يوجد اتصال' in t.inner_text('body')
 print('UI PASS')
 b.close()
