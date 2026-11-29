document.addEventListener('DOMContentLoaded', () => {
    void (async () => { try {
        const response = await fetch('/api/auth/status', { cache: 'no-store' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (!result.data.initialized) {
            document.getElementById('loginMessage').textContent = 'Primero cargue schema.sql y cree el super admin con el comando local: pnpm --dir backend auth:bootstrap.';
        } else if (!result.data.emailConfigured) {
            document.getElementById('loginMessage').textContent = 'Ya puedes iniciar sesión con tu cuenta. Si necesitas registrarte o recuperar tu contraseña, contacta al administrador para habilitar el correo.';
        }
    } catch (error) { document.getElementById('loginMessage').textContent = error.message || 'No se pudo conectar con el servidor'; } })();
    document.getElementById('loginForm').addEventListener('submit', async event => {
        event.preventDefault();
        const button = document.getElementById('loginSubmit');
        const errorBox = document.getElementById('loginError');
        button.disabled = true; errorBox.textContent = '';
        try {
            const response = await fetch('/api/auth/login', { method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
                    username: document.getElementById('loginEmail').value,
                    password: document.getElementById('loginPassword').value
                }) });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'No se pudo iniciar sesión');
            document.getElementById('loginPassword').value = '';
            window.location.replace(result.data.user.must_change_password ? '/change-password.html'
                : result.data.user.role === 'user' ? '/pages/portal.html' : '/index.html');
        } catch (error) { errorBox.textContent = error.message; }
        finally { button.disabled = false; }
    });
});
