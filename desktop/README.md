# Abrir la aplicación desde Windows

`Condominio.exe` es un lanzador de una instalación web autorizada, no un servidor ni una copia de la base de datos. Utiliza Chrome como ventana de aplicación y, si no está disponible, el navegador predeterminado.

## Uso

1. Abra el lanzador. Si solicita una dirección, ingrese el origen HTTPS de su instalación, sin contraseñas, tokens o conexiones de base de datos.
2. Pulse **Guardar y abrir** e ingrese con su propia cuenta en la web.
3. Para cambiar el origen, ejecute `Condominio.exe --configure`.

Solo se conserva la dirección pública en la configuración del perfil de Windows. El acceso a datos y los permisos continúan dependiendo del servidor. Antes de cerrar una sesión en un equipo compartido, utilice el cierre de sesión de la aplicación.

## Compilación

Desde la raíz, use `desktop/Build-Launcher.ps1` con `-Destination` apuntando a un archivo nuevo dentro de una carpeta existente. Requiere Windows y el compilador .NET Framework. El constructor incorpora el icono y rechaza sobrescribir un ejecutable existente.

No publique el ejecutable como sustituto de una distribución firmada y verificada. No desactive las protecciones de Windows ni configure la dirección de una base de datos como si fuera la aplicación.
