document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('passwordForm'); let submitting = false;
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submitting) return;
        const errorBox = document.getElementById('passwordError');
        errorBox.textContent = '';
        const newPassword = document.getElementById('newPassword').value;
        if (newPassword !== document.getElementById('repeatPassword').value) {
            errorBox.textContent = 'Las contraseñas no coinciden'; PasswordFeedback.show(errorBox.textContent, 'error'); return;
        }
        const currentPassword = document.getElementById('currentPassword').value;
        submitting = true; form.setAttribute('aria-busy', 'true');
        for (const control of form.querySelectorAll('input,button')) control.disabled = true;
        try {
            const result = await api.request('/auth/change-password', { method: 'POST', body: JSON.stringify({
                currentPassword, newPassword
            }) });
            AppAuth.acceptSession(result.data);
            form.reset(); form.hidden = true;
            document.getElementById('passwordMessage').textContent = 'Contraseña cambiada con éxito.';
            PasswordFeedback.redirectAfterChange(AppAuth.home());
        } catch (error) { errorBox.textContent = error.message; PasswordFeedback.show(error.message, 'error'); }
        finally {
            submitting = false; form.setAttribute('aria-busy', 'false');
            for (const control of form.querySelectorAll('input,button')) control.disabled = false;
        }
    });
});
