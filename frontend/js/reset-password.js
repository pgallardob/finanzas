document.addEventListener('DOMContentLoaded', () => {
    let token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    history.replaceState(null, '', window.location.pathname);
    if (!token || !/^[\w-]{43}$/.test(token)) {
        document.getElementById('resetError').textContent = 'Abra el enlace enviado a su correo o solicite uno nuevo.';
        document.getElementById('resetSubmit').disabled = true;
    }
    document.getElementById('resetForm').addEventListener('submit', async event => {
        event.preventDefault(); const errorBox = document.getElementById('resetError'); errorBox.textContent = '';
        const password = document.getElementById('resetPassword').value;
        if (password !== document.getElementById('resetRepeat').value) { errorBox.textContent = 'Las contraseñas no coinciden'; PasswordFeedback.show(errorBox.textContent, 'error'); return; }
        const button = event.submitter; button.disabled = true;
        try {
            const response = await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, newPassword: password }) });
            const result = await response.json(); if (!response.ok) throw new Error(result.error || 'No se pudo cambiar la contraseña');
            token = null; document.getElementById('resetForm').reset(); document.getElementById('resetForm').hidden = true;
            document.getElementById('resetMessage').textContent = result.data.message;
            PasswordFeedback.show('Contraseña cambiada con éxito. Ingrese con su nueva contraseña.');
        } catch (error) { errorBox.textContent = error.message; PasswordFeedback.show(error.message, 'error'); button.disabled = false; }
    });
});
