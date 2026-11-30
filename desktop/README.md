# Abrir Condominio desde el escritorio

**`Condominio.exe` es un lanzador de la instalación web, no un servidor ni una copia sin conexión.** Abre Chrome como ventana de aplicación; si Chrome no está instalado, usa el navegador predeterminado. La web ya está publicada en Render Free y no depende de que este computador permanezca encendido; puede suspenderse por inactividad o cuota del plan gratuito.

## Primer uso

1. Hacer doble clic en **Condominio.exe** en el escritorio.
2. Si solicita una dirección, ingresar exactamente `https://condominio-06t6.onrender.com/`, sin `/api`, rutas, contraseñas o códigos de acceso. No ingresar la conexión de Neon ni la dirección de otro proyecto.
3. Pulsar **Guardar y abrir**. Los siguientes inicios abren esa misma instalación; el ingreso y los permisos los comprueba el backend.

**Dirección verificada el 29 de noviembre de 2026:** [abrir Condominio](https://condominio-06t6.onrender.com/). La página de ingreso funciona por HTTPS. El usuario todavía debe confirmar su ingreso con la cuenta existente; no compartir contraseñas por chat.

## Cambiar la dirección

```powershell
& "$env:USERPROFILE\Desktop\Condominio.exe" --configure
```

El lanzador guarda solo la dirección pública en `%LOCALAPPDATA%\CondominioLauncher\app-url.txt`. No guarda contraseñas, tokens, conexiones de Neon o documentos, no inicia Node y no instala servicios. Cerrar su configuración no cambia la aplicación ni la base.

## Compilar y comprobar

Desde la raíz del repositorio, con Windows PowerShell y el compilador .NET Framework ya instalado:

```powershell
powershell.exe -NoProfile -File desktop\Build-Launcher.ps1
powershell.exe -NoProfile -File desktop\Test-Launcher.ps1
```

La compilación incorpora el icono, no necesita paquetes adicionales ni privilegios de administrador y **rechaza un ejecutable existente**, sin sobrescribirlo. Los temporales propios se eliminan al terminar. El archivo es una compilación local sin firma comercial; no desactivar antivirus o protecciones de Windows.

Verificación local del 29 de noviembre: **15/15 comprobaciones internas** —catorce casos de URL e icono incorporado— y apertura/cierre real de la ventana, con campo de dirección y ambos botones visibles dentro de sus límites. Después de publicar, se guardó la dirección real en el archivo de configuración de este usuario de Windows y se repitió el self-test: salida **0**, dirección coincidente y ejecutable sin cambios. En otro perfil o equipo debe configurarse su propia dirección.

La web se abrió también en el navegador y llegó a `/login.html` sin errores de recursos. El usuario informó que el lanzador solicitaba la URL y recibió la dirección exacta anterior; todavía no está confirmado que haya completado **Guardar y abrir** e ingresado. La validación de formato no acredita quién opera un sitio: usar únicamente la instalación autorizada.

El ejecutable creado en `C:\Users\pc\Desktop\Condominio.exe` ocupa **15.872 bytes**; SHA-256 `b93f79197c92de65662840ad440dfe89c8ee52587797c485fc977e856990eaf4`. La huella identifica esta compilación local, no es una firma de un proveedor ni una certificación de producción.

Preparación del servidor: [deploy/RENDER.md](../deploy/RENDER.md). No se crea ni publica un servicio desde este lanzador.
