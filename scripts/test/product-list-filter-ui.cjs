// Real list markup, filtering code and footer initializer; fixture records only, no database requests.
const {chromium}=require('../../.runtime/product-setup-qa/node_modules/playwright');
const fs=require('node:fs'), path=require('node:path'), http=require('node:http'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'), staticRoot=path.join(root,'src/main/resources/static');
const read=name=>fs.readFileSync(path.join(root,'src/main/resources/templates',name),'utf8');
const template=read('product/product.html');
const start=template.indexOf('<section id="productListFilters"');
const end=template.indexOf('</nav>',template.indexOf('product-list-pagination',start))+6;
const fragment=template.slice(start,end);
const initializer=read('common/footer.html').match(/<script>\s*const refreshDataTableIcons[\s\S]*?<\/script>/)[0];
const output=path.join(root,'.runtime/product-setup-qa/list-filter');fs.mkdirSync(output,{recursive:true});
const records=[
 {id:106,name:'YENA YECHUNPAL PLUSH KEYRING',type:'2',typeName:'MERCH',artist:'3',artistName:'YENA',status:'1',date:''},
 {id:105,name:'LE SSERAFIM Made My Night',type:'1',typeName:'ALBUM PRE-ORDER',artist:'1',artistName:'LE SSERAFIM',status:'1',date:'27/11/2026'},
 {id:104,name:'LE SSERAFIM Season <Holiday>',type:'3',typeName:'SEASONS GREETINGS',artist:'1',artistName:'LE SSERAFIM',status:'2',date:'20/11/2026'},
 {id:103,name:'ILLIT BREAK EVEN',type:'1',typeName:'ALBUM PRE-ORDER',artist:'2',artistName:'ILLIT',status:'1',date:'04/12/2026'},
 {id:102,name:'YUJU [𝚏𝚒𝚕𝚎. 07]',type:'1',typeName:'ALBUM PRE-ORDER',artist:'4',artistName:'YUJU',status:'1',date:'03/12/2569'},
 {id:101,name:'LE SSERAFIM Closed Album',type:'1',typeName:'ALBUM PRE-ORDER',artist:'1',artistName:'LE SSERAFIM',status:'2',date:'26/11/2026'},
 {id:100,name:'LE SSERAFIM Merch',type:'2',typeName:'MERCH',artist:'1',artistName:'LE SSERAFIM',status:'1',date:'05/12/2026'},
 ...Array.from({length:55},(_,i)=>({id:99-i,name:`Other Album ${i+1}`,type:'1',typeName:'ALBUM PRE-ORDER',artist:'5',artistName:'OTHER',status:'1',date:'20/12/2026'}))
];
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function html(empty){
 const rows=(empty?[]:records).map((r,i)=>`<tr data-product-id="${r.id}" data-product-type="${r.type}" data-product-artist="${r.artist}" data-product-status="${r.status}"><td><button class="edit" onclick="edit_data(${r.id})">ตั้งค่า</button></td><td><button class="price" onclick="ProductPriceTable.open(${r.id})">ราคา</button></td><td><button>ลบ</button></td><td>${i+1}</td><td></td><td>${escape(r.name)}</td><td>${r.typeName}</td><td>${r.artistName}</td><td>${r.date||'ไม่มีกำหนด'}</td><td>${r.status==='1'?'เปิดรับ':'ปิดรับ'}</td><td>สรุปจำนวนสั่งซื้อ</td></tr>`).join('');
 return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/mazer/dist/assets/css/bootstrap.css"><link rel="stylesheet" href="/mazer/dist/assets/css/app.css"><link rel="stylesheet" href="/mazer/dist/assets/css/css-style.css"><link rel="stylesheet" href="/css/theme.css"><link rel="stylesheet" href="/mazer/dist/assets/vendors/choices.js/choices.min.css"><link rel="stylesheet" href="/css/product-list.css"><style>#main{margin:0!important;padding:20px}button{font:inherit}</style><script src="/mazer/dist/assets/vendors/choices.js/choices.min.js"></script><script src="/script/product/list-filter.js"></script></head><body class="product-list-page"><main id="main"><h3>ข้อมูลสินค้า</h3><div class="card product-list-card"><div class="card-body product-list-body">${fragment.replace(/<tbody th:utext="\$\{mainProduct\}"><\/tbody>/,`<tbody>${rows}</tbody>`)}</div></div></main><table class="table" hidden><tbody><tr><td>Modal table</td></tr></tbody></table><script>window.__dataTables=0;window.simpleDatatables={DataTable:class{constructor(){window.__dataTables++}on(){}}};window.feather={replace(){}};window.__edits=[];window.__prices=[];window.edit_data=id=>__edits.push(id);window.ProductPriceTable={open:id=>__prices.push(id)};</script>${initializer}</body></html>`;
}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/product'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(html(url.searchParams.has('empty')));}
 const file=path.resolve(staticRoot,'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(staticRoot+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':{'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'}[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1050}}), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{const NativeDate=Date;window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:['2026-11-26T18:30:00Z']))}static now(){return new NativeDate('2026-11-26T18:30:00Z').getTime()}};});
  const url=`http://127.0.0.1:${server.address().port}/product`;
  const ids=()=>page.locator('#table1 tbody tr[data-product-id]').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.productId)));
  const search=async value=>{await page.locator('#productSearch').fill(value);await page.waitForTimeout(180);};
  const reset=()=>page.locator('#productFilterReset').click();
  const choose=async (id,value,query='')=>{
   const wrapper=page.locator('#'+id).locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " choices ")][1]');
   await wrapper.locator('.choices__inner').click();
   if(query) await wrapper.locator('input.choices__input').fill(query);
   await wrapper.locator('.choices__list--dropdown [data-choice-selectable][data-value="'+value+'"]').click();
   await page.waitForTimeout(60);
  };
  await page.goto(url);
  assert.equal((await ids()).length,50);assert.equal((await ids())[0],106);
  assert.equal(await page.evaluate(()=>__dataTables),0,'generic footer never initializes a second table on this page');
  await page.locator('#productPageNumbers button[data-page="2"]').click();assert.equal((await ids()).length,12);assert.equal(await page.locator('#productPageNumbers [aria-current="page"]').innerText(),'2');
  await choose('productPageSize','25');assert.equal((await ids()).length,25);
  await page.locator('#productNextPage').click();assert.ok(page.url().includes('page=2'));
  await search('nIgHt    le');assert.deepEqual(await ids(),[105]);assert.ok(!page.url().includes('page=2'));
  await reset();await search('file07');assert.deepEqual(await ids(),[102],'stylized Unicode and punctuation normalize consistently');
  await search('ตั้งค่า');assert.equal((await ids()).length,0,'action-button text is excluded from search');
  assert.equal(await page.locator('#table1 tbody td').getAttribute('colspan'),'11');
  await reset();
  await choose('productArtistFilter','1','SSERAFIM');await choose('productTypeFilter','1');await choose('productStatusFilter','1');
  assert.deepEqual(await ids(),[105],'artist, category and status use AND semantics');
  await search('album');assert.equal((await ids()).length,1);
  await page.reload();assert.deepEqual(await ids(),[105]);assert.equal(await page.locator('#productArtistFilter').inputValue(),'1');assert.equal(await page.locator('#productSearch').inputValue(),'album');
  await reset();assert.ok((await page.locator('#productArtistFilter').locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " choices ")][1]').locator('.choices__list--single').innerText()).includes('ทุกศิลปิน'));assert.equal(await page.locator('#productSearch').inputValue(),'');assert.equal(await page.locator('#productArtistFilter').inputValue(),'');
  await choose('productDeadlineFilter','soon');assert.deepEqual(await ids(),[105,103,102],'Bangkok date and Buddhist year both match the seven-day window');
  await choose('productDeadlineFilter','past');assert.deepEqual(await ids(),[104,101]);
  await choose('productDeadlineFilter','none');assert.deepEqual(await ids(),[106]);
  await reset();await choose('productPageSize','200');await choose('productSort','deadline');
  assert.deepEqual((await ids()).slice(0,3),[105,102,103]);assert.equal((await ids()).at(-1),106);
  await choose('productSort','oldest');assert.equal((await ids())[0],45);
  await search('YUJU');await page.locator('#table1 .edit').click();await page.locator('#table1 .price').click();
  assert.deepEqual(await page.evaluate(()=>__edits),[102]);assert.deepEqual(await page.evaluate(()=>__prices),[102],'row actions retain their real IDs after filtering');
  await reset();
  for(const width of [1440,768,390])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'the page does not overflow horizontally');
   await page.screenshot({path:path.join(output,`${theme}-${width}.png`)});
  }
  await page.goto(url+'?empty=1');assert.equal((await ids()).length,0);assert.ok((await page.locator('#table1 tbody').innerText()).includes('ยังไม่มีรายการสินค้า'));
  assert.equal(await page.locator('#productPreviousPage').isDisabled(),true);assert.equal(await page.locator('#productNextPage').isDisabled(),true);
  assert.deepEqual(errors,[]);
  console.log('PASS: combined filters, multiword/Unicode search, pagination, URL refresh state, Bangkok/Buddhist dates, sort, empty states, row actions, footer ownership, mobile and dark mode. No database writes.');
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
