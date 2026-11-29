document.addEventListener('DOMContentLoaded', () => {
    let token = new URLSearchParams(window.location.hash.slice(1)).get('token'); history.replaceState(null, '', window.location.pathname);
    const verifyButton = document.getElementById('verifyEmailButton'); verifyButton.disabled = !token || !/^[\w-]{43}$/.test(token);
    verifyButton.addEventListener('click', async () => {
        verifyButton.disabled = true; document.getElementById('verifyError').textContent = '';
        try {
            const response = await fetch('/api/auth/verify-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
            const result = await response.json(); if (!response.ok) throw new Error(result.error || 'No se pudo confirmar el correo');
            token = null; document.getElementById('verifyMessage').textContent = result.data.message;
        } catch (error) { document.getElementById('verifyError').textContent = error.message; verifyButton.disabled = false; }
    });
    document.getElementById('resendForm').addEventListener('submit', async event => {
        event.preventDefault(); const button = event.submitter; button.disabled = true; document.getElementById('verifyError').textContent = '';
        try {
            const response = await fetch('/api/auth/resend-verification', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: document.getElementById('resendEmail').value }) });
            const result = await response.json(); if (!response.ok) throw new Error(result.error || 'No se pudo solicitar otro enlace'); document.getElementById('verifyMessage').textContent = result.data.message;
        } catch (error) { document.getElementById('verifyError').textContent = error.message; }
        finally { button.disabled = false; }
    });
});
