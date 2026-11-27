// Real form and crop flow with mock APIs; no shop database or external AI calls.
const { chromium } = require('../../.runtime/product-setup-qa/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, 'src/main/resources/templates', name), 'utf8');
const staticRoot = path.join(root, 'src/main/resources/static');
const output = path.join(root, '.runtime/product-setup-qa/image-link');
fs.mkdirSync(output, { recursive: true });
let head = read('common/header.html').match(/<head[^>]*>[\s\S]*?<\/head>/)[0]
    .replace(/<script src="https:[^>]+><\/script>/g, '<script>window.feather={replace(){}};</script>').replace(/<link[^>]+https:[^>]+>/g, '');
let html = read('product/product.html').replace(/<head th:replace[^>]*><\/head>/, head)
    .replace(/<div th:replace="common\/menu :: menu"><\/div>/, '').replace(/<header th:replace[^>]*><\/header>/, '')
    .replace(/<div th:include="\.\/([^"\s]+)"><\/div>/g, (_, name) => read(`${name}.html`))
    .replace(/<footer th:replace[^>]*><\/footer>/, '<script src="/mazer/dist/assets/js/bootstrap.bundle.min.js"></script><script src="/mazer/dist/assets/vendors/sweetalert2/sweetalert2.all.min.js"></script>')
    .replace(/th:(src|href)="@\{([^}]+)\}"/g, '$1="$2"').replace(/<tbody th:utext="\$\{mainProduct\}"><\/tbody>/, '<tbody></tbody>');
for (const id of ['IdType', 'IdArtist', 'IdProductStatus']) html = html.replace(new RegExp(`(<select[^>]*id="${id}"[^>]*>)[\\s\\S]*?(</select>)`), '$1<option value="1">ตัวอย่าง</option>$2');
html = html.replace('</head>', '<style>#main{margin:0!important}</style></head>');
const server = http.createServer((req, res) => {
    if (req.url === '/product') { res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}); return res.end(html); }
    const file = path.resolve(staticRoot, '.' + decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(staticRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, {'Content-Type':{'.js':'text/javascript','.css':'text/css','.png':'image/png','.woff2':'font/woff2'}[path.extname(file)] || 'application/octet-stream'});
    fs.createReadStream(file).pipe(res);
});

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch({channel:'msedge',headless:true});
    try {
        const page = await browser.newPage({viewport:{width:1440,height:1050}});
        const errors=[], links=[], uploads=[], saves=[];
        let finishSlow;
        page.on('pageerror', error => errors.push(error.message));
        page.on('dialog', dialog => dialog.accept());
        const png = Buffer.from(await page.evaluate(() => {
            const c=document.createElement('canvas'); c.width=200; c.height=100;
            const x=c.getContext('2d'); x.fillStyle='white'; x.fillRect(0,0,200,100); x.fillStyle='black'; x.fillText('Album 790',20,40);
            return c.toDataURL('image/png').split(',')[1];
        }), 'base64');
        const imageBytes = process.env.IMAGE_LINK_SAMPLE ? fs.readFileSync(process.env.IMAGE_LINK_SAMPLE) : png;
        const imageType = process.env.IMAGE_LINK_SAMPLE ? 'image/jpeg' : 'image/png';
        const originalWidth = await page.evaluate(async ({base64,type}) => {
            const image = new Image(); image.src = `data:${type};base64,${base64}`; await image.decode(); return image.naturalWidth;
        }, {base64:imageBytes.toString('base64'),type:imageType});
        await page.route('https://images.example/**', route => route.fulfill({status:200,contentType:imageType,body:imageBytes}));
        await page.route('**/product/setup/**', async route => {
            const request=route.request(), url=request.url();
            if(url.endsWith('/options'))return route.fulfill({json:[{id:100,name:'ไม่มีเว็บ',delete:'A'}]});
            if(url.endsWith('/image/link')) {
                const value=request.postDataJSON().url; links.push(value);
                if(value.includes('slow')) await new Promise(resolve=>{finishSlow=resolve;});
                if(value.includes('bad'))return route.fulfill({status:422,json:{message:'ลิงก์นี้ไม่ใช่ภาพ PNG หรือ JPEG'}});
                if(value.includes('large'))return route.fulfill({status:413,json:{message:'ภาพต้องมีขนาดไม่เกิน 8 MB'}});
                return route.fulfill({status:200,contentType:imageType,body:imageBytes}).catch(()=>{});
            }
            if(url.endsWith('/image/read')) {
                uploads.push(request.postDataBuffer());
                return route.fulfill({json:{productName:'Linked Album',versions:[{name:'Standard',groups:[{name:'เดี่ยว',websites:['ไม่มีเว็บ'],price:790,deposit:350}]}],warnings:[],rawText:'ราคา790 มัดจำ350',readSource:'AI'}});
            }
            if(url.includes('/image/progress/'))return route.fulfill({json:{done:true,percent:100}});
            if(url.endsWith('/save')){saves.push(request.postDataJSON());return route.fulfill({status:500,json:{message:'No saves in UI test'}});}
            return route.fulfill({status:404,json:{message:'Unexpected request'}});
        });
        await page.goto(`http://127.0.0.1:${server.address().port}/product`);
        await page.evaluate(()=>ProductSetup.open());
        await page.locator('#pName').fill('ชื่อเดิมที่ต้องรักษา');
        await page.locator('#setupAiOpen').click();
        const input=page.locator('#setupImageUrl'), load=page.locator('#setupLoadImageUrl');
        await input.fill('file:///private.png'); await load.click();
        await page.locator('#setupImageError:not([hidden])').waitFor();
        assert.equal(links.length,0,'invalid protocols do not start downloads');
        const value='https://images.example/photo?format=png&name=orig';
        await input.fill(value); await input.press('Enter');
        await page.locator('#setupReadImage:enabled').waitFor();
        assert.deepEqual(links,[value]); assert.equal(uploads.length,0,'loading previews does not call AI');
        assert.equal(await page.locator('#setupImageCrop').isVisible(),true);
        await page.locator('#setupCropCanvas').press('Shift+ArrowLeft');
        await page.locator('#setupReadImage').click();
        await page.locator('#setupImageResult:not([hidden])').waitFor();
        assert.equal(uploads.length,1);
        const signature=Buffer.from([137,80,78,71,13,10,26,10]);
        const start=uploads[0].indexOf(signature); assert.ok(start>=0);
        assert.equal(uploads[0].readUInt32BE(start+16),originalWidth-1,'AI receives the crop rather than the full linked image');
        assert.equal(uploads[0].includes(Buffer.from(value)),false,'source URL is not included in AI upload');
        assert.equal(await page.locator('#pPic').inputValue(),'','image link is not applied before review');
        await page.locator('#setupApplyImage').click();
        assert.equal(await page.locator('#pPic').inputValue(),value,'reviewed image link transfers into the product form');
        assert.equal(await page.locator('#showImage').getAttribute('src'),value,'product preview is updated with the link');
        await page.locator('#setupAiOpen').click();
        const nextUrl='https://images.example/second.jpg';
        await input.fill(nextUrl); await load.click(); await page.locator('#setupReadImage:enabled').waitFor();
        await page.locator('#setupReadImage').click(); await page.locator('#setupImageResult:not([hidden])').waitFor();
        await page.locator('#setupApplyImage').click();
        assert.equal(await page.locator('#pPic').inputValue(),value,'default review preserves an existing product image');
        await page.evaluate(url=>ProductSetup.importDraft({versions:[],imageUrl:url,replaceProductDetails:true}),nextUrl);
        assert.equal(await page.locator('#pPic').inputValue(),nextUrl,'explicit replacement can change an existing product image');
        await page.locator('#pPic').fill('');
        await page.locator('#setupAiOpen').click();
        await page.locator('#setupImageFile').setInputFiles({name:'local.png',mimeType:'image/png',buffer:png});
        await page.locator('#setupReadImage:enabled').waitFor();
        await page.locator('#setupReadImage').click(); await page.locator('#setupImageResult:not([hidden])').waitFor();
        await page.locator('#setupApplyImage').click();
        assert.equal(await page.locator('#pPic').inputValue(),'','local uploads do not reuse an earlier image URL');
        await page.locator('#setupAiOpen').click();
        for(const [url,message] of [['https://images.example/bad','ไม่ใช่ภาพ'],['https://images.example/large','8 MB']]) {
            await input.fill(url); await load.click();
            await page.locator('#setupImageError:not([hidden])').waitFor();
            assert.ok((await page.locator('#setupImageError').innerText()).includes(message));
            await load.waitFor({state:'visible'});
            await page.waitForFunction(()=>!document.getElementById('setupAiFields').disabled);
            assert.equal(await page.locator('#pName').inputValue(),'ชื่อเดิมที่ต้องรักษา');
        }
        await input.fill('https://images.example/slow'); await load.click();
        await page.waitForFunction(()=>document.getElementById('setupStopImage').textContent==='หยุดโหลดภาพ');
        while(!finishSlow) await new Promise(resolve=>setTimeout(resolve,10));
        await page.locator('#setupStopImage').click(); finishSlow();
        await page.waitForFunction(()=>!document.getElementById('setupAiFields').disabled);
        assert.equal(await page.locator('#setupReadImage').isDisabled(),true,'cancelled link response cannot enable stale image reads');
        await input.fill(value); await load.click(); await page.locator('#setupReadImage:enabled').waitFor();
        await page.setViewportSize({width:390,height:844});
        assert.equal(await page.locator('#setupLoadImageUrl').isVisible(),true);
        assert.ok(await page.locator('#setupAiDialog').evaluate(n=>n.scrollWidth<=n.clientWidth+1),'no horizontal overflow on mobile');
        await page.screenshot({path:path.join(output,'mobile.png')});
        assert.deepEqual(errors,[]); assert.equal(saves.length,0);
        console.log('PASS: URL preview and form transfer, image preview, preserve/replace, no stale URL after file upload, cropped AI upload, invalid link, oversize, cancellation/retry and mobile layout. No database writes.');
    } finally { await browser.close(); server.close(); }
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
