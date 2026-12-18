// Community names come only from an authorized context; the personal credit is shared.
(() => {
    if (window.AppFooter) return;
    const text = '© 2026 Administrador Condominio. Todos los derechos reservados. Desarrollado por P.Gallardo.';
    let footer = null;
    function measure() {
        if (footer) document.documentElement.style.setProperty('--app-footer-height', `${Math.ceil(footer.getBoundingClientRect().height)}px`);
    }
    function mount() {
        if (footer) return;
        const body = document.body;
        body.style.setProperty('--app-original-bottom-space', getComputedStyle(body).paddingBottom);
        footer = body.querySelector(':scope > footer') || document.createElement('footer');
        footer.id = 'appFooter'; footer.classList.add('app-footer');
        // Existing personalized markup is retained; generic legacy footers receive the same credit.
        if (footer.textContent.trim() !== text) {
            const paragraph = document.createElement('p'); paragraph.textContent = text; footer.replaceChildren(paragraph);
        }
        if (!footer.isConnected) body.appendChild(footer);
        body.classList.add('has-app-footer'); measure();
        if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(footer);
        window.addEventListener('resize', measure);
    }
    window.AppFooter = Object.freeze({ refresh: measure, setCommunity(name) {
        const apply = () => { if (footer) { footer.textContent = `© 2026 Administrador Condominio ${name}. Todos los derechos reservados. Desarrollado por P.Gallardo.`; measure(); } };
        if (footer) apply(); else document.addEventListener('DOMContentLoaded', apply, { once: true });
    } });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
    else mount();
})();
