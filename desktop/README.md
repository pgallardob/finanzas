# Abrir Condominio desde el escritorio

**`Condominio.exe` es un lanzador de la instalación web, no un servidor ni una copia sin conexión.** Abre Chrome como ventana de aplicación; si Chrome no está instalado, usa el navegador predeterminado. El backend seguirá funcionando en Render cuando este computador se apague, una vez que el despliegue esté autorizado y verificado.

## Primer uso

1. Hacer doble clic en **Condominio.exe** en el escritorio.
2. Cuando exista la publicación de Condominio, ingresar su dirección HTTPS principal, sin `/api`, rutas, contraseñas o códigos de acceso. No usar la dirección de Los-Olivos ni un ejemplo.
3. Pulsar **Guardar y abrir**. Los siguientes inicios abren esa misma instalación; el ingreso y los permisos los comprueba el backend.

**La aplicación todavía no está publicada.** Mientras no haya una URL real, el ejecutable muestra la configuración. No reemplaza ese paso ni permite consultar datos offline.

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

Verificación local del 29 de noviembre: **15/15 comprobaciones internas** —catorce casos de URL e icono incorporado— y apertura/cierre real de la ventana, con campo de dirección y ambos botones visibles dentro de sus límites. No se abrió un destino de Internet, no se escribieron ajustes del usuario y no se probó una aplicación Render que aún no existe. La validación de formato de una URL no acredita quién opera ese sitio: usar únicamente la instalación autorizada.

La compilación coloca `Condominio.exe` en el escritorio del usuario y muestra su tamaño y huella SHA-256. Esa huella identifica el archivo generado, no es una firma de un proveedor ni una certificación de producción.

Preparación del servidor: [deploy/RENDER.md](../deploy/RENDER.md). No se crea ni publica un servicio desde este lanzador.
