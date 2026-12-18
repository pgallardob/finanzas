window.PasswordFeedback = (() => {
    const key = 'condominio:password-change-notice';
    const successMessage = 'Contraseña cambiada con éxito.';
    const resetMessage = 'Contraseña restablecida con éxito. Ingrese con su contraseña temporal.';
    function show(message, state = 'success') {
        document.getElementById('passwordFeedbackNotification')?.remove();
        const notice = document.createElement('div'); notice.id = 'passwordFeedbackNotification';
        notice.className = 'toast show password-feedback-toast'; notice.dataset.state = state;
        notice.setAttribute('role', state === 'error' ? 'alert' : 'status'); notice.setAttribute('aria-atomic', 'true');
        const text = document.createElement('span'); text.textContent = message;
        const close = document.createElement('button'); close.type = 'button'; close.textContent = '×';
        close.setAttribute('aria-label', 'Cerrar mensaje'); close.addEventListener('click', () => notice.remove());
        notice.append(text, close); document.body.append(notice); return notice;
    }
    function redirectWithNotice(destination, code) {
        const target = ['/pages/portal.html', '/login.html'].includes(destination) ? destination : '/index.html';
        let queued = false;
        // Only a fixed public result code is stored, never credentials or identity.
        try { sessionStorage.setItem(key, code); queued = true; } catch { /* Keep success visible on this page instead. */ }
        if (queued) { window.location.replace(target); return; }
        const notice = show(code === 'reset' ? resetMessage : successMessage);
        const link = document.createElement('a'); link.href = target; link.textContent = 'Continuar'; link.className = 'btn btn-secondary';
        notice.append(link);
    }
    document.addEventListener('DOMContentLoaded', () => {
        try {
            const code = sessionStorage.getItem(key); sessionStorage.removeItem(key);
            if (code === 'changed') show(successMessage);
            else if (code === 'reset') show(resetMessage);
        } catch { /* No notice can be restored when session storage is unavailable. */ }
    });
    return { show, redirectAfterChange: destination => redirectWithNotice(destination, 'changed'),
        redirectAfterReset: () => redirectWithNotice('/login.html', 'reset') };
})();
