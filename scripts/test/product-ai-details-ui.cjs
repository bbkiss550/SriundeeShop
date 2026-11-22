// Exercises the real modal and scripts against mock APIs; never writes to the shop database.
const { chromium } = require('../../.runtime/product-setup-qa/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, 'src/main/resources/templates', name), 'utf8');
const staticRoot = path.join(root, 'src/main/resources/static');
const output = path.join(root, '.runtime/product-setup-qa/ai-details');
fs.mkdirSync(output, { recursive: true });
let head = read('common/header.html').match(/<head[^>]*>[\s\S]*?<\/head>/)[0]
    .replace(/<script src="https:[^>]+><\/script>/g, '<script>window.feather={replace(){}};</script>')
    .replace(/<link[^>]+https:[^>]+>/g, '');
let html = read('product/product.html').replace(/<head th:replace[^>]*><\/head>/, head)
    .replace(/<div th:replace="common\/menu :: menu"><\/div>/, '')
    .replace(/<header th:replace[^>]*><\/header>/, '')
    .replace(/<div th:include="\.\/([^"\s]+)"><\/div>/g, (_, name) => read(`${name}.html`))
    .replace(/<footer th:replace[^>]*><\/footer>/, '<script src="/mazer/dist/assets/js/bootstrap.bundle.min.js"></script><script src="/mazer/dist/assets/vendors/sweetalert2/sweetalert2.all.min.js"></script>')
    .replace(/th:(src|href)="@\{([^}]+)\}"/g, '$1="$2"')
    .replace(/<tbody th:utext="\$\{mainProduct\}"><\/tbody>/, '<tbody></tbody>');
for (const id of ['IdType', 'IdArtist', 'IdProductStatus']) {
    const options = id === 'IdArtist'
        ? Array.from({ length: 30 }, (_, index) => `<option value="${index + 1}">ศิลปินตัวอย่าง ${index + 1}</option>`).join('')
        : '<option value="1">ตัวอย่าง</option>';
    html = html.replace(new RegExp(`(<select[^>]*id="${id}"[^>]*>)[\\s\\S]*?(</select>)`), `$1${options}$2`);
}
html = html.replace('</head>', '<style>#main{margin:0!important}</style></head>');
html=html.replace('ศิลปินตัวอย่าง 1</option>','ITZY</option>').replace('ศิลปินตัวอย่าง 2</option>','B1A4</option>');
html=html.replace(/(<select[^>]*id="IdType"[^>]*>)[\s\S]*?(<\/select>)/,'$1<option value="1">ALBUM PRE-ORDER</option>$2');
const server = http.createServer((req, res) => {
    if (req.url === '/product') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(html); }
    const file = path.resolve(staticRoot, '.' + decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(staticRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    const types = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
const sites = [{ id: 1, name: 'Weverse Shop', delete: 'A' }, { id: 2, name: 'Ktown4u', delete: 'A' }, { id: 100, name: 'ไม่มีเว็บ', delete: 'A' }];
const existing = { product: { id: 10, name: 'Existing Album', type: 1, artist: 1, product_status: 1, end_date: null, send_date: null, pic: '' }, websites: sites,
    versions: [{ id: 20, name: 'Standard', groups: [{ name: 'เดี่ยว', websiteIds: [1,2], price: 650, deposit: 300, coverIds: { 1: 101, 2: 102 } }] }] };

(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const browser=await chromium.launch({channel:'msedge',headless:true});
    try {
        const page=await browser.newPage({viewport:{width:1440,height:1050}});
        const errors=[],submissions=[],artistAdds=[],typeAdds=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('dialog',dialog=>dialog.accept());
        let response={productName:"B1A4 2027 SEASON'S GREETINGS", productDetails:{artistName:'B1A4',typeName:'Album',groupName:'HYPE',endDate:'2026-11-25',sendDate:'2027-01-04',artistId:777},
            versions:[{name:'Standard',groups:[{name:'เดี่ยว',websites:['Weverse Shop'],price:650,deposit:300}]}],warnings:[],rawText:"B1A4 2027 SEASON'S GREETINGS",readSource:'AI'};
        await page.route('**/product/setup/**',route=>{
            const request=route.request(),url=request.url();
            if(url.endsWith('/options'))return route.fulfill({json:sites});
            if(url.includes('/image/progress/'))return route.fulfill({json:{done:true,percent:100}});
            if(url.includes('/image/cancel/'))return route.fulfill({json:{done:true,cancelled:true}});
            if(url.endsWith('/image/parse')||url.endsWith('/image/read'))return route.fulfill({json:response});
            if(url.endsWith('/artists/groups'))return route.fulfill({json:[{id:2,name:'HYPE',delete:'A'}]});
            if(url.endsWith('/artists')){artistAdds.push(request.postDataJSON());return route.fulfill({json:{id:99,name:artistAdds.at(-1).name,group:2,delete:'A'}});}
            if(url.endsWith('/types')){typeAdds.push(request.postDataJSON());return route.fulfill({json:{id:8,name:typeAdds.at(-1).name,delete:'A'}});}
            if(url.endsWith('/save')){submissions.push(request.postDataJSON());return route.fulfill({status:500,json:{message:'Test keeps the form open'}});}
            return route.fulfill({status:404,json:{message:'Unexpected request'}});
        });
        const read=async()=>{
            await page.locator('#setupAiOpen').click();
            await page.locator('[data-import-source="text"]').click();
            await page.locator('#setupTextInput').fill('ประกาศข้อมูลสินค้าที่ต้องการอ่าน');
            await page.locator('#setupReadText').click();
            await page.locator('#setupImageResult:not([hidden])').waitFor();
            await page.locator('#setupAiFields:enabled').waitFor();
        };
        const apply=async()=>{await page.locator('#setupApplyImage').click();await page.waitForFunction(()=>!document.getElementById('setupAiDialog').open);};
        await page.goto(`http://127.0.0.1:${server.address().port}/product`);
        await page.locator('.product-create-button').click();
        await page.locator('#productSetupFields:enabled').waitFor();
        await read();
        assert.equal(await page.locator('#setupDraftArtist').inputValue(),'2','matches an existing artist, ignores AI-supplied IDs');
        assert.equal(await page.locator('#setupDraftType').inputValue(),'1','maps Album to the sole album type');
        assert.equal(await page.locator('#setupDraftGroup').inputValue(),'HYPE');
        for(const theme of ['light','dark'])for(const width of [1440,768,390]){
            await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
            await page.setViewportSize({width,height:1050});
            assert(await page.locator('.setup-ai-body').evaluate(node=>node.scrollWidth<=node.clientWidth+1));
            await page.locator('#setupDraftDetails').screenshot({path:path.join(output,`metadata-${theme}-${width}.png`)});
        }
        assert.equal(submissions.length,0,'AI draft does not save a product');
        await apply();
        assert.equal(await page.locator('#pName').inputValue(),response.productName);
        assert.equal(await page.locator('#IdArtist').inputValue(),'2');
        assert.equal(await page.locator('#IdType').inputValue(),'1');
        assert.equal(await page.locator('#end_date').inputValue(),'2026-11-25');
        assert.equal(await page.locator('#send_date').inputValue(),'2027-01-04');
        assert.equal(await page.locator('#end_date_unscheduled').isChecked(),false);
        assert.equal(await page.locator('[data-prop="price"]').first().inputValue(),'650');

        await page.locator('#pName').fill('Manual product name');
        await page.locator('#setupArtistChoice').click();
        await page.locator('[data-artist-id="1"]').click();
        response={...response,productName:'Replacement product',productDetails:{...response.productDetails,endDate:'2026-12-01'}};
        await read();await apply();
        assert.equal(await page.locator('#pName').inputValue(),'Manual product name');
        assert.equal(await page.locator('#IdArtist').inputValue(),'1');
        assert.equal(await page.locator('#end_date').inputValue(),'2026-11-25','default import preserves existing dates');
        await read();await page.locator('#setupDraftReplace').check();await apply();
        assert.equal(await page.locator('#pName').inputValue(),'Replacement product');
        assert.equal(await page.locator('#IdArtist').inputValue(),'2');
        assert.equal(await page.locator('#end_date').inputValue(),'2026-12-01');

        response={...response,versions:[],productDetails:{artistName:'NEW ARTIST',typeName:'OFFICIAL MERCH',groupName:'HYPE',endDate:null,sendDate:null}};
        await read();
        assert.equal(await page.locator('#setupDraftArtist').inputValue(),'');
        assert.equal(await page.locator('#setupDraftType').inputValue(),'');
        await page.locator('#setupDraftArtistAdd').click();
        await page.locator('#setupArtistGroup option[value="2"]').waitFor({state:'attached'});
        await page.locator('#setupArtistSave:enabled').waitFor();
        assert.equal(await page.locator('#setupArtistName').inputValue(),'NEW ARTIST');
        assert.equal(await page.locator('#setupArtistGroup').inputValue(),'2','prefills the explicitly extracted agency');
        await page.locator('#setupArtistSave').click();
        await page.locator('#setupArtistDialog').waitFor({state:'hidden'});
        assert.equal(await page.locator('#setupDraftArtist').inputValue(),'99');
        await page.locator('#setupDraftTypeAdd').click();
        assert.equal(await page.locator('#setupTypeName').inputValue(),'OFFICIAL MERCH');
        await page.locator('#setupTypeSave').click();
        await page.locator('#setupTypeDialog').waitFor({state:'hidden'});
        assert.equal(await page.locator('#setupDraftType').inputValue(),'8');
        await page.locator('#setupDraftReplace').check();await apply();
        assert.deepEqual(artistAdds,[{name:'NEW ARTIST',groupId:2}]);
        assert.deepEqual(typeAdds,[{name:'OFFICIAL MERCH'}]);
        assert.equal(await page.locator('#IdArtist').inputValue(),'99');
        assert.equal(await page.locator('#IdType').inputValue(),'8');
        assert.equal(await page.locator('#end_date').inputValue(),'2026-12-01','missing AI dates never erase existing ones');
        assert.equal(await page.locator('[data-prop="price"]').first().inputValue(),'650','metadata-only result retains offers');

        await page.evaluate(()=>document.getElementById('IdArtist').add(new Option('B1A4','88')));
        response={...response,productDetails:{artistName:'B1A4',typeName:'ALBUM PRE-ORDER',groupName:null,endDate:null,sendDate:null}};
        await read();
        assert.equal(await page.locator('#setupDraftArtist').inputValue(),'','ambiguous artist names are not auto-selected');
        assert.match(await page.locator('#setupDraftArtistHint').innerText(),/หลายรายการ/);
        await page.locator('#setupDraftArtist').selectOption('2');
        await page.locator('#setupDraftReplace').check();await apply();
        await page.locator('#setupSaveButton').click();
        await page.locator('#productSetupError:not([hidden])').waitFor();
        assert.equal(submissions.length,1);
        assert.equal(submissions[0].product.artist,2);
        assert.equal(submissions[0].product.type,1);
        assert.equal(submissions[0].product.end_date,'2026-12-01');
        assert.deepEqual(errors,[]);
        console.log('PASS: full AI product details, catalogue matching, dates, preserve/replace, metadata-only import, new artist+agency and type, ambiguity, 3 viewport sizes, no database writes.');
    }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
