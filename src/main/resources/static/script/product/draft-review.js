/* Resolve AI suggestions against existing catalogue choices before touching the product form. */
window.ProductDraftReview = (() => {
    const byId = id => document.getElementById(id);
    const norm = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    let artistSuggestion = '', typeSuggestion = '';
    const options = id => [...byId(id).options].filter(option => option.value);
    function inferTitle(raw) {
        return String(raw || '').split(/\r?\n/).map(line => line.trim()).find(line => line.length <= 255
            && /album|season.?s greetings|light\s*stick|official.*(?:merch|membership)/i.test(line)
            && !/ver\.?\s*$/i.test(line) && !/(?:ราคา|price|มัดจำ|deposit)\s*[:\d]/i.test(line)) || '';
    }
    function inferArtist(title) {
        const text = String(title || '').normalize('NFKC').toLowerCase();
        const matches = options('IdArtist').filter(option => {
            const name = option.textContent.normalize('NFKC').toLowerCase();
            const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{M}\\p{N}])`, 'u').test(text);
        });
        return matches.length === 1 ? matches[0].textContent : '';
    }
    function typeMatches(name) {
        const all = options('IdType');
        const exact = all.filter(option => norm(option.textContent) === norm(name));
        if (exact.length) return exact;
        const key = ['lightstick', 'membership', 'merch', 'album'].find(word => norm(name).includes(word));
        return key ? all.filter(option => norm(option.textContent).includes(key)) : [];
    }
    function fillSelect(targetId, sourceId, suggestion, chosen) {
        const select = byId(targetId);
        select.replaceChildren(new Option('ยังไม่ระบุ / เลือกจากรายการ', ''), ...options(sourceId).map(option => new Option(option.textContent, option.value)));
        const matches = sourceId === 'IdType' ? typeMatches(suggestion) : options(sourceId).filter(option => norm(option.textContent) === norm(suggestion));
        select.value = chosen && [...select.options].some(option => option.value === String(chosen)) ? String(chosen)
            : matches.length === 1 ? matches[0].value : '';
        const hint = byId(sourceId === 'IdArtist' ? 'setupDraftArtistHint' : 'setupDraftTypeHint');
        hint.textContent = select.value ? 'เลือกจากรายการในระบบแล้ว'
            : suggestion ? `อ่านได้ “${suggestion}” · ${matches.length > 1 ? 'พบหลายรายการ กรุณาเลือก' : 'ยังไม่พบในระบบ เลือกเองหรือกด + เพื่อเพิ่ม'}` : 'ยังไม่พบข้อมูลนี้ เลือกจากรายการได้';
    }
    function render(draft) {
        const details = draft.productDetails || {};
        const title = draft.productName || inferTitle(draft.rawText);
        byId('setupDraftProductName').value = title;
        artistSuggestion = details.artistName || inferArtist(title);
        typeSuggestion = details.typeName || title;
        fillSelect('setupDraftArtist', 'IdArtist', artistSuggestion);
        fillSelect('setupDraftType', 'IdType', typeSuggestion);
        byId('setupDraftGroup').value = details.groupName || '';
        byId('setupDraftEndDate').value = details.endDate || '';
        byId('setupDraftSendDate').value = details.sendDate || '';
        byId('setupDraftReplace').checked = false;
    }
    function collect(draft) {
        const artist = byId('setupDraftArtist'), type = byId('setupDraftType');
        return { ...draft, productName: byId('setupDraftProductName').value.trim(), replaceProductDetails: byId('setupDraftReplace').checked,
            productDetails: { artistId: Number(artist.value) || null, typeId: Number(type.value) || null,
                artistName: artist.value ? artist.selectedOptions[0].textContent : artistSuggestion,
                typeName: type.value ? type.selectedOptions[0].textContent : typeSuggestion,
                groupName: byId('setupDraftGroup').value.trim(), endDate: byId('setupDraftEndDate').value, sendDate: byId('setupDraftSendDate').value } };
    }
    const hasData = draft => Boolean(draft.productName || Object.values(draft.productDetails || {}).some(Boolean));
    document.addEventListener('DOMContentLoaded', () => {
        const modal = byId('modalManageData');
        if (!byId('setupDraftDetails')) return;
        byId('setupDraftArtistAdd').addEventListener('click', () => ProductSetup.openArtist(artistSuggestion, byId('setupDraftGroup').value.trim()));
        byId('setupDraftTypeAdd').addEventListener('click', () => ProductSetup.openType(typeSuggestion));
        modal.addEventListener('setup:artists-changed', event => fillSelect('setupDraftArtist', 'IdArtist', artistSuggestion, event.detail.artist.id));
        modal.addEventListener('setup:types-changed', event => fillSelect('setupDraftType', 'IdType', typeSuggestion, event.detail.type.id));
        byId('setupDraftDetails').addEventListener('input', () => modal.dispatchEvent(new Event('setup:draft-details-changed')));
    });
    return { render, collect, hasData };
})();
