(() => {
    'use strict';
    const el = id => document.getElementById(id);
    let report = null;
    let loading = false;
    let copyNoticeTimer;
    function copyNotice(message, failed = false) {
        const notice = el('copy-status');
        window.clearTimeout(copyNoticeTimer);
        notice.textContent = message;
        notice.classList.toggle('copy-failed', failed);
        notice.hidden = false;
        copyNoticeTimer = window.setTimeout(() => { notice.hidden = true; }, 3500);
    }
    function copyWithSelection(text) {
        const previousFocus = document.activeElement;
        const input = document.createElement('textarea');
        input.value = text;
        input.className = 'copy-selection';
        input.readOnly = true;
        document.body.append(input);
        try {
            input.select();
            if (!document.execCommand('copy')) throw new Error('Copy unavailable');
        } finally {
            input.remove();
            previousFocus?.focus({ preventScroll: true });
        }
    }
    function productNames(names) {
        const container = document.createElement('div');
        container.className = 'product-names';
        [...new Set(names)].filter(Boolean).forEach(name => {
            const row = document.createElement('div');
            row.className = 'product-name';
            const label = document.createElement('span');
            label.textContent = name;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'copy-name-button';
            button.textContent = 'คัดลอก';
            button.setAttribute('aria-label', `คัดลอกชื่อสินค้า ${name}`);
            button.addEventListener('click', async () => {
                button.disabled = true;
                try {
                    try {
                        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
                        await navigator.clipboard.writeText(name);
                    } catch {
                        copyWithSelection(name);
                    }
                    copyNotice('คัดลอกชื่อสินค้าแล้ว');
                } catch {
                    copyNotice('คัดลอกไม่สำเร็จ กรุณาเลือกชื่อและคัดลอกด้วยตนเอง', true);
                } finally {
                    button.disabled = false;
                }
            });
            row.append(label, button);
            container.append(row);
        });
        return container;
    }
    const formatDate = value => new Intl.DateTimeFormat('th-TH', {
        dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Bangkok'
    }).format(new Date(value));
    const refs = references => {
        const sheets = new Map();
        references.forEach(ref => {
            if (!sheets.has(ref.sheet)) sheets.set(ref.sheet, []);
            sheets.get(ref.sheet).push(`C${ref.row}`);
        });
        return [...sheets].map(([sheet, rows]) => `${sheet}!${rows.join(', ')}`).join('; ');
    };
    const includesQuery = item => JSON.stringify(item).toLocaleLowerCase().includes(el('search').value.trim().toLocaleLowerCase());
    function renderTable(id, rows, columns) {
        const body = el(id);
        const fragment = document.createDocumentFragment();
        rows.forEach(values => {
            const tr = document.createElement('tr');
            values.forEach(value => {
                const td = document.createElement('td');
                if (value instanceof Node) td.append(value);
                else td.textContent = String(value);
                tr.append(td);
            });
            fragment.append(tr);
        });
        if (!rows.length) {
            const tr = document.createElement('tr'); const td = document.createElement('td');
            td.colSpan = columns; td.className = 'empty';
            td.textContent = el('search').value ? 'ไม่พบรายการที่ตรงกับคำค้น' : 'ไม่มีรายการ';
            tr.append(td); fragment.append(tr);
        }
        body.replaceChildren(fragment);
    }
    function render() {
        if (!report) return;
        el('system-count').textContent = report.systemProducts;
        el('matched-count').textContent = report.matched.length;
        el('missing-count').textContent = report.missing.length;
        el('system-only-count').textContent = report.systemOnly.length;
        el('missing-badge').textContent = report.missing.length;
        el('matched-badge').textContent = report.matched.length;
        const sheetInfo = Object.entries(report.sheetRows).map(([sheet, count]) => `${sheet} ${count} แถว`).join(' และ ');
        el('scope').textContent = `อ่าน ${sheetInfo} รวม ${report.sourceRows} แถวรายละเอียดคำสั่งซื้อ ไม่ใช่จำนวนชิ้น • ใช้ชีต Orders และชีต5 เป็นแหล่งเปรียบเทียบ โดยไม่รวมชีตสำเนาและบันทึกการค้นหา`;
        renderTable('missing-rows', report.missing.filter(includesQuery).map(item => [productNames(item.fileNames), item.rowCount, refs(item.references)]), 3);
        renderTable('matched-rows', report.matched.filter(includesQuery).map(item => [item.productId, productNames([item.systemName]), item.rowCount, refs(item.references)]), 4);
        renderTable('name-rows', report.matched.filter(item => item.fileNames.some(name => name !== item.systemName)).filter(includesQuery)
            .map(item => [item.productId, productNames([item.systemName]), productNames(item.fileNames), refs(item.references)]), 4);
        el('system-only').hidden = !report.systemOnly.length;
        renderTable('system-only-rows', report.systemOnly.filter(includesQuery).map(item => [item.id, productNames([item.name])]), 2);
        const issueNodes = report.variantIssues.filter(includesQuery).map(issue => {
            const block = document.createElement('div'); block.className = 'issue';
            const title = document.createElement('strong'); title.append(productNames([issue.productName]));
            const productId = document.createElement('span'); productId.textContent = `ID ${issue.productId}`;
            const message = document.createElement('p'); message.textContent = issue.message;
            const source = document.createElement('span'); source.textContent = refs(issue.references);
            block.append(title, productId, message, source); return block;
        });
        if (!issueNodes.length) {
            const text = document.createElement('p'); text.className = 'muted';
            text.textContent = 'ไม่พบข้อสังเกตจากกฎตรวจ SPECIAL ver. นี้ ยังไม่ได้ตรวจความตรงกันของทุกตัวเลือก';
            issueNodes.push(text);
        }
        el('variant-issues').replaceChildren(...issueNodes);
    }
    async function refresh() {
        if (loading) return;
        loading = true;
        el('refresh').disabled = true;
        el('refresh').textContent = 'กำลังอัปเดต…';
        try {
            const response = await fetch('/product-comparison/data', { cache: 'no-store', signal: AbortSignal.timeout(20000) });
            const type = response.headers.get('content-type') || '';
            if (response.status === 401 || response.redirected || !type.includes('application/json')) {
                el('login-link').hidden = false;
                throw new Error('กรุณาเข้าสู่ระบบเพื่ออ่านข้อมูลล่าสุด');
            }
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'อัปเดตข้อมูลไม่สำเร็จ');
            report = data;
            render();
            el('report').hidden = false;
            el('report').classList.remove('stale');
            el('error').hidden = true;
            el('login-link').hidden = true;
            el('sync-status').textContent = `เชื่อมต่อแล้ว • อัปเดตล่าสุด ${formatDate(data.checkedAt)}`;
            el('source-info').textContent = `${data.sourceFile} • ไฟล์แก้ไขล่าสุด ${formatDate(data.sourceModifiedAt)}`;
        } catch (error) {
            el('error-message').textContent = error.name === 'TimeoutError' ? 'การอัปเดตใช้เวลานาน กรุณาลองใหม่' : (error.message || 'เชื่อมต่อไม่สำเร็จ');
            el('error').hidden = false;
            el('sync-status').textContent = report ? `ข้อมูลยังไม่อัปเดต • แสดงผลที่อ่านเมื่อ ${formatDate(report.checkedAt)}` : 'ยังอ่านข้อมูลล่าสุดไม่ได้';
            el('report').classList.add('stale');
        } finally {
            loading = false;
            el('refresh').disabled = false;
            el('refresh').textContent = 'อัปเดตข้อมูล';
        }
    }
    el('refresh').addEventListener('click', refresh);
    el('search').addEventListener('input', render);
    el('auto-refresh').addEventListener('change', () => { if (el('auto-refresh').checked) refresh(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && el('auto-refresh').checked) refresh(); });
    window.setInterval(() => { if (!document.hidden && el('auto-refresh').checked) refresh(); }, 30000);
    refresh();
})();
