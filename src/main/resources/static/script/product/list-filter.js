/* Product list search, filters and pagination share one source of rows and URL state. */
document.addEventListener('DOMContentLoaded', () => {
    const byId = id => document.getElementById(id);
    const table = byId('table1');
    if (!table || !byId('productListFilters')) return;
    const body = table.tBodies[0];
    const normalize = value => String(value || '').normalize('NFKC').toLocaleLowerCase('th-TH').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
    const compact = value => normalize(value).replace(/[\s\p{P}\p{S}]+/gu, '');
    const compareText = (a, b) => a.localeCompare(b, 'th', { numeric: true, sensitivity: 'base' });
    function dateKey(value) {
        const match = String(value || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (!match) return '';
        let year = Number(match[3]); if (year >= 2400) year -= 543;
        const month = Number(match[2]), day = Number(match[1]);
        const date = new Date(Date.UTC(year, month - 1, day));
        return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : '';
    }
    const rows = [...body.rows].filter(row => row.cells.length === 11).map((node, index) => {
        const cell = i => node.cells[i].textContent.trim();
        return { node, index, id: Number(node.dataset.productId) || 0, name: cell(5), artistLabel: cell(7), typeLabel: cell(6), statusLabel: cell(9),
            artist: node.dataset.productArtist || cell(7), type: node.dataset.productType || cell(6), status: node.dataset.productStatus || cell(9),
            date: dateKey(cell(8)), search: compact([node.dataset.productId, cell(5), cell(6), cell(7), cell(9)].join(' ')) };
    });
    function populate(id, key, label) {
        const values = new Map();
        rows.forEach(row => { if (row[key] && row[label]) values.set(row[key], row[label]); });
        [...values].sort((a, b) => compareText(a[1], b[1])).forEach(([value, text]) => byId(id).add(new Option(text, value)));
    }
    populate('productArtistFilter', 'artist', 'artistLabel');
    populate('productTypeFilter', 'type', 'typeLabel');
    populate('productStatusFilter', 'status', 'statusLabel');
    const fields = { q: 'productSearch', artist: 'productArtistFilter', type: 'productTypeFilter', status: 'productStatusFilter', deadline: 'productDeadlineFilter', sort: 'productSort', pageSize: 'productPageSize' };
    const params = new URL(window.location.href).searchParams;
    for (const [key, id] of Object.entries(fields)) {
        const value = params.get(key);
        if (value == null) continue;
        const input = byId(id);
        if (key === 'q') input.value = value.slice(0, 255);
        else if ([...input.options].some(option => option.value === value)) input.value = value;
    }
    const dropdowns = new Map();
    if (window.Choices) Object.values(fields).filter(id => id !== 'productSearch').forEach(id => {
        const label = document.querySelector(`label[for="${id}"]`);
        label.id = `${id}Label`;
        dropdowns.set(id, new Choices(byId(id), {
            searchEnabled: true, searchPlaceholderValue: 'พิมพ์เพื่อค้นหา...',
            noResultsText: 'ไม่พบตัวเลือก', noChoicesText: 'ไม่มีตัวเลือก',
            itemSelectText: '', shouldSort: false, allowHTML: false,
            labelId: label.id, searchResultLimit: 1000
        }));
    });
    let page = Math.max(1, Math.min(rows.length || 1, Number.parseInt(params.get('page'), 10) || 1));
    let debounce;
    function renderPageNumbers(pages) {
        const fragment = document.createDocumentFragment();
        const visible = new Set([1, pages]);
        for (let n = Math.max(1, page - 1); n <= Math.min(pages, page + 1); n++) visible.add(n);
        let previous = 0;
        [...visible].sort((a, b) => a - b).forEach(n => {
            if (previous && n - previous > 1) {
                const gap = document.createElement('span'); gap.textContent = '…'; gap.setAttribute('aria-hidden', 'true'); fragment.append(gap);
            }
            const button = document.createElement('button');
            button.type = 'button'; button.className = `btn ${n === page ? 'btn-primary' : 'btn-outline-primary'}`;
            button.dataset.page = n; button.textContent = n; button.setAttribute('aria-label', `หน้า ${n}`);
            if (n === page) button.setAttribute('aria-current', 'page');
            fragment.append(button); previous = n;
        });
        byId('productPageNumbers').replaceChildren(fragment);
    }
    function todayInBangkok() {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
        const value = name => parts.find(part => part.type === name).value;
        return `${value('year')}-${value('month')}-${value('day')}`;
    }
    function render() {
        const today = todayInBangkok();
        const week = new Date(`${today}T00:00:00Z`); week.setUTCDate(week.getUTCDate() + 7);
        const lastDay = week.toISOString().slice(0, 10);
        const terms = normalize(byId('productSearch').value).split(' ').map(compact).filter(Boolean);
        const artist = byId('productArtistFilter').value, type = byId('productTypeFilter').value, status = byId('productStatusFilter').value;
        const deadline = byId('productDeadlineFilter').value;
        const selected = rows.filter(row => terms.every(term => row.search.includes(term))
            && (!artist || row.artist === artist) && (!type || row.type === type) && (!status || row.status === status)
            && (!deadline || deadline === 'none' && !row.date || deadline === 'past' && row.date && row.date < today
                || deadline === 'soon' && row.date && row.date >= today && row.date <= lastDay));
        const sort = byId('productSort').value;
        selected.sort((a, b) => {
            if (sort === 'name') return compareText(a.name.normalize('NFKC'), b.name.normalize('NFKC')) || a.index - b.index;
            if (sort === 'oldest') return a.id - b.id || b.index - a.index;
            if (sort === 'deadline') {
                const rank = row => !row.date ? 2 : row.date >= today ? 0 : 1;
                return rank(a) - rank(b) || (rank(a) === 1 ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)) || a.index - b.index;
            }
            return b.id - a.id || a.index - b.index;
        });
        const size = Number(byId('productPageSize').value);
        const pages = Math.max(1, Math.ceil(selected.length / size));
        page = Math.min(page, pages);
        const start = (page - 1) * size;
        const fragment = document.createDocumentFragment();
        selected.slice(start, start + size).forEach(row => fragment.append(row.node));
        if (!selected.length) {
            const row = document.createElement('tr'), cell = document.createElement('td');
            cell.colSpan = 11; cell.className = 'product-filter-empty';
            cell.textContent = rows.length ? 'ไม่พบสินค้าที่ตรงกับเงื่อนไข ลองเปลี่ยนคำค้นหาหรือล้างตัวกรอง' : 'ยังไม่มีรายการสินค้า';
            row.append(cell); fragment.append(row);
        }
        body.replaceChildren(fragment);
        const number = value => value.toLocaleString('th-TH');
        byId('productFilterCount').textContent = `พบ ${number(selected.length)} จาก ${number(rows.length)} รายการ${selected.length ? ` · แสดง ${number(start + 1)}–${number(Math.min(start + size, selected.length))}` : ''}`;
        byId('productPageInfo').textContent = `หน้า ${number(page)} / ${number(pages)}`;
        byId('productPreviousPage').disabled = page === 1;
        byId('productNextPage').disabled = page === pages;
        renderPageNumbers(pages);
        const url = new URL(window.location.href);
        for (const [key, id] of Object.entries(fields)) {
            const value = byId(id).value.trim();
            if (!value || key === 'sort' && value === 'newest' || key === 'pageSize' && value === '50') url.searchParams.delete(key);
            else url.searchParams.set(key, value);
        }
        if (page === 1) url.searchParams.delete('page'); else url.searchParams.set('page', String(page));
        if (url.href !== window.location.href) window.history.replaceState(null, '', url);
        window.feather?.replace();
    }
    function changed() { clearTimeout(debounce); page = 1; render(); }
    byId('productSearch').addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(changed, 120); });
    Object.values(fields).filter(id => id !== 'productSearch').forEach(id => byId(id).addEventListener('change', changed));
    byId('productFilterReset').addEventListener('click', () => {
        for (const key of ['q', 'artist', 'type', 'status', 'deadline']) {
            const id = fields[key];
            if (dropdowns.has(id)) dropdowns.get(id).setChoiceByValue('');
            else byId(id).value = '';
        }
        changed();
    });
    byId('productPageNumbers').addEventListener('click', event => {
        const button = event.target.closest('button[data-page]');
        if (button) { page = Number(button.dataset.page); render(); byId('productPageNumbers').querySelector('[aria-current="page"]')?.focus(); }
    });
    byId('productPreviousPage').addEventListener('click', () => { if (page > 1) { page--; render(); } });
    byId('productNextPage').addEventListener('click', () => { page++; render(); });
    render();
});
