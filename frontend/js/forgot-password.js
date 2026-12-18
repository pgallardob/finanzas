document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('forgotForm').addEventListener('submit', async event => {
        event.preventDefault(); const button = event.submitter; button.disabled = true; document.getElementById('forgotError').textContent = '';
        try {
            const response = await fetch('/api/auth/forgot-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: document.getElementById('forgotEmail').value }) });
            const result = await response.json(); if (!response.ok) throw new Error(result.error || 'No se pudo procesar la solicitud');
            document.getElementById('forgotMessage').textContent = result.data.message;
        } catch (error) { document.getElementById('forgotError').textContent = error.message; }
        finally { button.disabled = false; }
    });
});
