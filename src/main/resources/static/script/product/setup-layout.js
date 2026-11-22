/* Keep the editable product form mounted while the AI helper is open. */
window.ProductSetupLayout = (() => {
    const byId = id => document.getElementById(id);
    function closeAi(applied = false) {
        const dialog = byId('setupAiDialog');
        if (!dialog?.open || byId('setupAiFields').disabled) return;
        dialog.close();
        if (applied) {
            byId('setupInfoSection').scrollIntoView({ block: 'start', behavior: 'auto' });
            byId('pName').focus({ preventScroll: true });
        }
    }
    document.addEventListener('DOMContentLoaded', () => {
        const modal = byId('modalManageData');
        const dialog = byId('setupAiDialog');
        if (!modal || !dialog) return;
        byId('setupVariantsTitle').tabIndex = -1;
        byId('setupAiOpen').addEventListener('click', () => {
            if (byId('setupAiOpen').disabled || dialog.open) return;
            byId('setupArtistPicker').open = false;
            modal.querySelectorAll('.pricing-more-menu:popover-open').forEach(menu => menu.hidePopover());
            dialog.showModal();
        });
        dialog.querySelectorAll('[data-ai-close]').forEach(button => button.addEventListener('click', () => closeAi()));
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            closeAi();
        });
        dialog.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            closeAi();
        });
        new MutationObserver(() => {
            dialog.querySelectorAll('[data-ai-close]').forEach(button => { button.disabled = byId('setupAiFields').disabled; });
        }).observe(byId('setupAiFields'), { attributes: true, attributeFilter: ['disabled'] });
        modal.addEventListener('setup:reset', () => { if (dialog.open) dialog.close(); });
        modal.addEventListener('hidden.bs.modal', () => { if (dialog.open) dialog.close(); });
    });
    return { closeAi };
})();
