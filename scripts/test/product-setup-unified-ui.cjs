// Exercises the real modal and scripts against mock APIs; never writes to the shop database.
const { chromium } = require('../../.runtime/product-setup-qa/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, 'src/main/resources/templates', name), 'utf8');
const staticRoot = path.join(root, 'src/main/resources/static');
const output = path.join(root, '.runtime/product-setup-qa/flow');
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

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
        const errors = [], submissions = [], uploads = [];
        let failSave = true, failParse = false, slowParse = false, finishSlowParse, unknownDraft = false;
        page.on('pageerror', error => errors.push(error.message));
        page.on('dialog', dialog => dialog.accept());
        const draft = name => ({ productName: 'AI Album Name', versions: [{ name,
            groups: [{ name: 'เดี่ยว', websites: [unknownDraft ? 'Future Shop' : 'Ktown4u'], price: 500, deposit: 200 }] }], warnings: [], readSource: 'AI', rawText: 'Ktown4u\nAlbum 500 มัดจำ 200' });
        await page.route('**/product/setup/**', async route => {
            const request = route.request(), url = request.url();
            if (url.includes('/image/cancel/')) return route.fulfill({json:{done:true,cancelled:true,percent:0}});
            if (url.includes('/image/progress/')) return route.fulfill({json:{done:false,cancelled:false,percent:50}});
            if (url.endsWith('/options')) return route.fulfill({ json: sites });
            if (url.endsWith('/artists/groups')) return route.fulfill({ json: [{ id: 2, name: 'HYPE', delete: 'A' }] });
            if (url.endsWith('/websites')) return route.fulfill({ json: { id:77,name:request.postDataJSON().name,delete:'A' } });
            if (url.endsWith('/save')) {
                submissions.push(request.postDataJSON());
                return route.fulfill(failSave ? { status: 500, json: { message: 'ทดลองบันทึกไม่สำเร็จ' } }
                    : { json: { productId: 10, versionCount: submissions.at(-1).versions.length, offerCount: 4 } });
            }
            if (url.endsWith('/image/parse')) {
                if (slowParse) { await new Promise(resolve => { finishSlowParse=resolve; }); try { await route.fulfill({ json: draft('Cancelled Version') }); } catch (_) {} return; }
                return route.fulfill(failParse ? { status: 503, json: { message: 'ทดลองอ่านไม่สำเร็จ' } } : { json: draft('Imported Version') });
            }
            if (url.endsWith('/image/read')) {
                const body = request.postDataBuffer();
                assert(body.includes(Buffer.from('selected-crop.png')), 'upload contains the selected crop');
                uploads.push(body.length);
                return route.fulfill({ json: draft('Image Version') });
            }
            if (url.endsWith('/10')) return route.fulfill({ json: existing });
            return route.fulfill({ status: 404, json: { message: 'Unexpected request' } });
        });
        await page.goto(`http://127.0.0.1:${server.address().port}/product`);
        await page.locator('.product-create-button').click();
        await page.locator('#productSetupFields:enabled').waitFor();
        assert.equal(await page.locator('#modalManageData [role="tab"], #modalManageData [role="tablist"]').count(), 0);
        assert(await page.locator('#setupInfoSection').isVisible());
        assert(await page.locator('#setupPricingSection').isVisible());
        assert(await page.locator('#setupSaveButton').isVisible());
        assert.equal(await page.locator('#setupAiDialog').evaluate(node => node.open), false);

        await page.locator('#setupSaveButton').click();
        assert.equal(submissions.length, 0);
        assert.equal(await page.locator('#pName').getAttribute('aria-invalid'), 'true');
        for (const theme of ['light', 'dark']) {
            await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
            for (const width of [1440,768,390]) {
                await page.setViewportSize({ width, height: 1050 });
                for (const id of ['pName', 'IdType', 'setupArtistChoice', 'IdProductStatus']) {
                    const control = page.locator(`#${id}`);
                    const forId = id === 'setupArtistChoice' ? 'setupArtistChoice' : id;
                    const label = page.locator(`label[for="${forId}"]`);
                    const a = await label.boundingBox(), b = await control.boundingBox();
                    assert(Math.abs(a.y-b.y) < 1, `${id} label aligns with its input`);
                    assert(Math.abs(a.x+a.width-b.x) < 1, `${id} label touches the left edge`);
                    assert.equal(Math.round(b.height),44);
                }
                const offset = await page.locator('#IdProductStatus').evaluate(node => node.offsetTop);
                await page.locator('#setupArtistChoice').click();
                await page.locator('#setupArtistSearch').waitFor({ state:'visible' });
                assert.equal(await page.locator('#IdProductStatus').evaluate(node => node.offsetTop), offset);
                await page.locator('#setupArtistSearch').press('Escape');
                assert(await page.locator('#modalManageData').isVisible());
                assert(await page.locator('#modalManageData .modal-body').evaluate(node => node.scrollWidth <= node.clientWidth + 1));
                await page.locator('#modalManageData .modal-body').evaluate(node => node.scrollTo({ top:0, behavior:'instant' }));
                await page.locator('#modalManageData .modal-content').screenshot({ path: path.join(output, `unified-${theme}-${width}.png`) });
            }
        }
        await page.setViewportSize({ width:1440, height:1050 });
        await page.locator('#pName').fill('Name I typed');
        await page.locator('#IdType').selectOption('1');
        await page.locator('#setupArtistChoice').click();
        await page.locator('[data-artist-id="1"]').click();
        await page.locator('.pricing-group > summary [data-setup-action="manage-sites"]').first().click();
        await page.locator('[data-panel-site="1"]').check();
        await page.locator('[data-panel-site="2"]').check();
        await page.locator('[data-setup-action="save-sites"]').click();
        const firstPrice = page.locator('[data-prop="price"]').first();
        await firstPrice.fill('650');
        await page.locator('[data-prop="deposit"]').first().fill('700');
        await page.locator('#setupSaveButton').click();
        assert.equal(submissions.length,0,'invalid deposits never reach the server');
        await page.locator('[data-prop="deposit"]').first().fill('300');

        assert.equal(await page.locator('details.pricing-cover').count(), 0, 'covers do not add another accordion level');
        await page.locator('.pricing-cover-row .pricing-more-toggle').first().click();
        await page.locator('.pricing-more-menu:popover-open [data-setup-action="copy-row"]').click();
        assert.equal(await page.locator('.pricing-cover-row [data-prop="price"]:visible').count(), 2, 'all covers are editable immediately in an open version');
        assert.equal(await page.locator('.pricing-cover-number').count(), 0, 'cover numbering is removed');
        await page.locator('.pricing-cover-name > [data-setup-action="remove-row"]').last().click();
        await page.locator('.swal2-confirm').click();
        await page.waitForFunction(() => document.querySelectorAll('.pricing-cover-row').length === 1);
        assert.equal(await page.locator('.pricing-cover-row [data-prop="price"]:visible').count(), 1);

        await page.locator('#setupAiOpen').click();
        await page.locator('#setupAiDialog').waitFor({ state:'visible' });
        assert(await page.locator('#modalManageData').isVisible());
        await page.locator('[data-import-source="text"]').click();
        await page.locator('#setupTextInput').fill('My announcement');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('setupAiDialog').open);
        assert(await page.locator('#modalManageData').isVisible());
        assert.equal(await page.locator('#pName').inputValue(),'Name I typed');
        assert.equal(await firstPrice.inputValue(),'650');
        await page.locator('#setupAiOpen').click();
        assert.equal(await page.locator('#setupTextInput').inputValue(),'My announcement');
        unknownDraft=true;
        await page.locator('#setupReadText').click();
        await page.locator('#setupImageResult:not([hidden])').waitFor();
        await page.locator('#setupUnknownWebsites button').click();
        await page.locator('#setupWebsiteDialog').waitFor({state:'visible'});
        assert.equal(await page.locator('#setupWebsiteName').inputValue(),'Future Shop');
        await page.locator('#setupWebsiteSave').click();
        await page.locator('#setupWebsiteDialog').waitFor({state:'hidden'});
        await page.locator('#setupAiFields:enabled').waitFor();
        assert.equal(await page.locator('#setupAiDialog').evaluate(node=>node.open),true,'adding a missing website keeps the AI helper open');
        unknownDraft=false;
        for (const width of [1440,768,390]) {
            await page.setViewportSize({ width, height:1050 });
            assert(await page.locator('.setup-ai-body').evaluate(node => node.scrollWidth <= node.clientWidth+1));
            await page.screenshot({ path:path.join(output,`ai-dialog-${width}.png`) });
        }
        assert.equal(submissions.length,0,'AI review does not save products');
        await page.locator('#setupApplyImage').click();
        await page.waitForFunction(() => !document.getElementById('setupAiDialog').open);
        assert.equal(await page.locator('#pName').inputValue(),'Name I typed');
        assert.equal(await firstPrice.inputValue(),'650');
        assert.equal(await page.locator('.pricing-version').count(),2);

        await page.locator('#setupAiOpen').click();
        await page.locator('#setupTextInput').fill('Try again');
        failParse = true;
        await page.locator('#setupReadText').click();
        await page.locator('#setupImageError:not([hidden])').waitFor();
        await page.locator('#setupAiFields:enabled').waitFor();
        assert.equal(await page.locator('#setupAiDialog').evaluate(node=>node.open),true);
        assert.equal(await firstPrice.inputValue(),'650');
        failParse = false; slowParse = true;
        await page.locator('#setupReadText').click();
        await page.locator('#setupStopImage').waitFor({state:'visible'});
        assert(await page.locator('#productSetupFields').evaluate(node => node.disabled));
        assert(await page.locator('[data-ai-close]').first().isDisabled());
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#setupAiDialog').evaluate(node=>node.open),true,'busy AI cannot close mid-request');
        await page.locator('#setupStopImage').click();
        await page.locator('#setupAiFields:enabled').waitFor();
        finishSlowParse?.();
        await page.waitForTimeout(100);
        assert.equal(await page.locator('.pricing-version').count(),2,'cancelled response never changes the form');
        slowParse = false;

        await page.locator('[data-import-source="image"]').click();
        const dataUrl = await page.evaluate(() => {
            const canvas=document.createElement('canvas'); canvas.width=400;canvas.height=300;
            const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,400,300);ctx.fillStyle='black';ctx.font='24px sans-serif';ctx.fillText('Album 500',20,50);
            return canvas.toDataURL('image/png');
        });
        await page.locator('#setupImageFile').setInputFiles({ name:'announcement.png',mimeType:'image/png',buffer:Buffer.from(dataUrl.split(',')[1],'base64') });
        await page.locator('#setupReadImage:enabled').waitFor();
        await page.locator('#setupReadImage').click();
        await page.locator('#setupImageResult:not([hidden])').waitFor();
        await page.locator('#setupApplyImage').click();
        await page.waitForFunction(() => !document.getElementById('setupAiDialog').open);
        assert.equal(uploads.length,1);
        assert.equal(await page.locator('.pricing-version').count(),3);

        await page.setViewportSize({width:1440,height:1050});
        await page.locator('#setupArtistAddOutside').click();
        await page.locator('#setupArtistGroup option[value="2"]').waitFor({state:'attached'});
        assert.equal(await page.locator('label[for="setupArtistGroup"]').innerText(),'ค่าย *');
        await page.screenshot({path:path.join(output,'artist-labels.png')});
        await page.locator('#setupArtistCancel').click();
        await page.locator('#setupSaveButton').click();
        await page.locator('#productSetupError:not([hidden])').waitFor();
        assert.equal(submissions.length,1);
        assert(await page.locator('#modalManageData').isVisible());
        assert.equal(await page.locator('#pName').inputValue(),'Name I typed');
        assert.equal(submissions[0].versions.length,3);
        assert.deepEqual(submissions[0].versions[0].groups[0].websiteIds,[1,2]);
        failSave=false;
        await page.locator('#setupSaveButton').click();
        await page.locator('.swal2-confirm').click();
        await page.waitForLoadState('domcontentloaded');
        await page.evaluate(()=>ProductSetup.open(10));
        await page.locator('#productSetupFields:enabled').waitFor();
        await page.locator('#setupSaveButton').click();
        await page.locator('.swal2-confirm').click();
        const edit=submissions.at(-1);
        assert.equal(edit.product.id,10);
        assert.equal(edit.versions[0].id,20);
        assert.deepEqual(edit.versions[0].groups[0].coverIds,{1:101,2:102});
        assert.deepEqual(errors,[]);
        console.log('PASS: one form without tabs; joined labels at 1440/768/390 in light/dark; AI dialog draft preservation, text/image import, cancellation, failed-save recovery and existing IDs. No database writes.');
    } finally { await browser.close();server.close(); }
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
