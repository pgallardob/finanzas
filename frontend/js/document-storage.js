// Deployment capabilities never grant account permissions or mutate saved records.
window.DocumentStorage = (() => {
    let mode = 'full';
    let configured = false;
    const message = 'Modo de emisión y descarga: los datos se conservan en la base. Esta instalación no guarda adjuntos, logos cargados ni certificados de firma propios.';
    function unavailable() {
        return Object.assign(new Error('Los archivos adjuntos no están disponibles en esta instalación. Puede emitir y descargar los PDF generados por el sistema.'),
            { code: 'DOCUMENT_STORAGE_DISABLED', outcomeUncertain: false });
    }
    function isArchivedUrl(value) {
        try {
            const url = new URL(value, location.origin);
            return url.origin === location.origin && (/^\/uploads\//.test(url.pathname)
                || /^\/api\/(?:portal\/)?certificates\/[^/]+\/(?:file|download)\/?$/.test(url.pathname)
                || url.pathname === '/api/certificate-issuance/logo');
        } catch { return false; }
    }
    function target(node) {
        return node.getAttribute('href') || node.getAttribute('data-portal-preview') || node.getAttribute('data-document-url') || node.getAttribute('data-preview-url');
    }
    function mark(node) {
        if ('disabled' in node && !node.disabled) node.disabled = true;
        if (node.getAttribute('aria-disabled') !== 'true') node.setAttribute('aria-disabled', 'true');
        if (!node.classList.contains('document-storage-unavailable')) node.classList.add('document-storage-unavailable');
        node.title = 'No disponible en modo de emisión y descarga.';
    }
    function refresh() {
        if (mode !== 'emit-only' || !document.body) return;
        let notice = document.getElementById('documentStorageNotice');
        if (!notice) {
            notice = document.createElement('p'); notice.id = 'documentStorageNotice'; notice.className = 'document-mode-notice';
            notice.setAttribute('role', 'status'); notice.textContent = message;
            (document.querySelector('main') || document.body).prepend(notice);
        }
        for (const input of document.querySelectorAll('input[type="file"]')) {
            mark(input);
            const label = input.closest('label') || (input.id && document.querySelector('label[for="' + CSS.escape(input.id) + '"]'));
            if (label) mark(label);
        }
        for (const node of document.querySelectorAll('[data-document-storage],a[href],button[data-portal-preview],button[data-document-url],button[data-preview-url]')) {
            if (node.hasAttribute('data-document-storage') || isArchivedUrl(target(node))) mark(node);
        }
    }
    function configure(capabilities) {
        const next = capabilities?.documentStorageMode || 'full';
        if (capabilities && (!['full', 'emit-only'].includes(next)
            || capabilities.fileUploads !== (next === 'full') || capabilities.fileArchive !== (next === 'full')
            || capabilities.customSigning !== (next === 'full') || capabilities.systemSigning !== true)) {
            throw new Error('No se pudo verificar el modo de documentos de esta instalación. Actualice antes de continuar.');
        }
        if (configured && next !== mode) throw new Error('El modo de documentos cambió. Actualice la página antes de continuar.');
        mode = next; configured = true; refresh();
    }
    function block(event) {
        if (mode !== 'emit-only') return;
        const node = event.target?.closest?.('a[href],button,[data-document-storage]');
        if (node && (node.hasAttribute('data-document-storage') || isArchivedUrl(target(node)))) {
            event.preventDefault(); event.stopImmediatePropagation();
            if (typeof showToast === 'function') showToast(unavailable().message, 'warning');
        }
    }
    function observe() {
        if (!document.body) return;
        new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
        refresh();
    }
    document.addEventListener('click', block, true);
    document.addEventListener('auxclick', block, true);
    if (document.body) observe(); else document.addEventListener('DOMContentLoaded', observe, { once: true });
    return { configure, refresh, isArchivedUrl, get available() { return mode === 'full'; },
        requireAvailable() { if (mode === 'emit-only') throw unavailable(); } };
})();
