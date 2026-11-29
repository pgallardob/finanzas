function resetPasswordVisibility(root = document) {
    for (const button of root.querySelectorAll('[data-password-target]')) {
        const input = document.getElementById(button.dataset.passwordTarget);
        if (input) input.type = 'password';
        button.dispatchEvent(new Event('password-visibility-reset'));
    }
}
function initializePasswordVisibility() {
    const visibleIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
    const hiddenIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m3 3 18 18M9.5 5.3A12 12 0 0 1 12 5c6.4 0 10 7 10 7a19 19 0 0 1-3.3 4.2M6.2 6.2A21 21 0 0 0 2 12s3.6 7 10 7a12 12 0 0 0 5-1.2"/><path d="M10 10a3 3 0 0 0 4 4"/></svg>';
    for (const button of document.querySelectorAll('[data-password-target]')) {
        const input = document.getElementById(button.dataset.passwordTarget);
        if (!input || button.dataset.initialized) continue;
        button.dataset.initialized = 'true'; button.type = 'button';
        const sync = () => {
            const disabled = input.matches(':disabled');
            if (disabled) input.type = 'password';
            const visible = input.type === 'text'; button.disabled = disabled;
            button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
            button.setAttribute('aria-pressed', String(visible)); button.innerHTML = visible ? hiddenIcon : visibleIcon;
        };
        button.setAttribute('aria-controls', input.id); sync();
        button.addEventListener('click', () => {
            if (input.matches(':disabled')) return;
            input.type = input.type === 'password' ? 'text' : 'password'; sync();
        });
        button.addEventListener('password-visibility-reset', sync);
        input.closest('form')?.addEventListener('reset', () => { input.type = 'password'; sync(); });
        const observer = new MutationObserver(sync);
        observer.observe(input, { attributes: true, attributeFilter: ['disabled'] });
        if (input.closest('fieldset')) observer.observe(input.closest('fieldset'), { attributes: true, attributeFilter: ['disabled'] });
    }
}
document.addEventListener('DOMContentLoaded', initializePasswordVisibility);
