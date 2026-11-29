// Shared convention for every new or updated select in the application.
window.FormSelects = (() => {
    const collator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
    function populate(id, choices, selected = '') {
        const select = typeof id === 'string' ? document.getElementById(id) : id;
        const placeholder = new Option('Seleccione una opción', '', true, true);
        const options = [...choices].sort((a, b) => collator.compare(a.label, b.label))
            .map(choice => new Option(choice.label, String(choice.value)));
        select.replaceChildren(placeholder, ...options);
        const value = String(selected ?? '');
        select.value = options.some(option => option.value === value) ? value : '';
    }
    return { populate };
})();
