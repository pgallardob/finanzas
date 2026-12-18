let registrationOptions = [];
let registrationUsernameReady = false;
let registrationModeLoaded = false;
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('registerRole').addEventListener('change', renderRegistrationRole);
    void loadRegistrationOptions();
    document.getElementById('registerSubmit').disabled = true;
    void loadRegistrationMode();
    document.getElementById('registerForm').addEventListener('submit', async event => {
        event.preventDefault(); const button = event.submitter; const errorBox = document.getElementById('registerError'); errorBox.textContent = '';
        if (!registrationModeLoaded) { errorBox.textContent = 'Espere a que se verifique la configuración de registro.'; return; }
        const password = document.getElementById('registerPassword').value;
        if (password !== document.getElementById('registerRepeat').value) { errorBox.textContent = 'Las contraseñas no coinciden'; PasswordFeedback.show(errorBox.textContent, 'error'); return; }
        button.disabled = true;
        try {
            const response = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
                full_name: document.getElementById('registerName').value, email: document.getElementById('registerEmail').value,
                password, requested_role: document.getElementById('registerRole').value,
                ...(registrationUsernameReady ? { username: document.getElementById('registerUsername').value } : {})
            }) });
            const result = await response.json(); if (!response.ok) throw new Error(result.error || 'No se pudo registrar la solicitud');
            document.getElementById('registerMessage').textContent = `${result.data.message} ${registrationUsernameReady
                ? 'Cada usuario de acceso identifica una sola cuenta. Un correo puede compartirse entre cuentas con usuarios distintos; no se cambian las credenciales ni el cargo de una cuenta existente. Para recuperar una cuenta, indique su usuario de acceso.'
                : 'Cada correo identifica una sola cuenta: si ya está registrado, esta solicitud no crea otra cuenta ni cambia su contraseña o cargo. Para una cuenta adicional, utilice otro correo.'}`;
            document.getElementById('registerPassword').value = ''; document.getElementById('registerRepeat').value = '';
            resetPasswordVisibility(document.getElementById('registerForm'));
        } catch (error) { errorBox.textContent = error.message; }
        finally { button.disabled = false; }
    });
});
async function loadRegistrationMode() {
    try {
        const response = await fetch('/api/auth/status', { cache: 'no-store' }); const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudo verificar la configuración del registro');
        registrationUsernameReady = result.data.usernameLoginReady === true;
        const input = document.getElementById('registerUsername');
        document.getElementById('registerUsernameGroup').hidden = !registrationUsernameReady;
        input.disabled = !registrationUsernameReady; input.required = registrationUsernameReady;
        registrationModeLoaded = result.data.initialized === true;
        document.getElementById('registerSubmit').disabled = !registrationModeLoaded;
        if (!registrationModeLoaded) document.getElementById('registerError').textContent = 'El responsable debe completar la instalación antes de habilitar el registro.';
    } catch (error) { document.getElementById('registerError').textContent = error.message; }
}
async function loadRegistrationOptions() {
    try {
        const response = await fetch('/api/auth/registration-options'); const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        registrationOptions = result.data; renderRegistrationRole();
    } catch (error) { document.getElementById('registerError').textContent = error.message; }
}
function renderRegistrationRole() {
    const option = registrationOptions.find(role => role.code === document.getElementById('registerRole').value);
    const container = document.getElementById('rolePreview'); container.replaceChildren();
    if (!option) { container.textContent = 'Selecciona un cargo para conocer sus permisos.'; return; }
    const details = document.createElement('details');
    const summary = document.createElement('summary'); summary.textContent = `Ver permisos de ${option.name} (${option.privileges.length})`; details.appendChild(summary);
    const list = document.createElement('ul');
    list.setAttribute('role', 'list');
    for (const privilege of option.privileges) { const item = document.createElement('li'); item.textContent = privilege; list.appendChild(item); }
    details.appendChild(list);
    const note = document.createElement('p'); note.textContent = option.code === 'user' ? 'Podrás consultar tus unidades asignadas después de confirmar tu correo.' : 'Estos permisos estarán disponibles cuando el administrador principal apruebe tu solicitud.'; details.appendChild(note);
    container.appendChild(details);
}
