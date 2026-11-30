# Firma del sistema y datos de la comunidad

La etapa actual del producto utiliza una **firma del sistema con certificado autofirmado**. Los PDFs tienen una presentación limpia, sin avisos, marcas de agua o nombres de archivo de demostración. La firma contratada queda preparada para cuando una comunidad decida incorporarla; no es un requisito para el trabajo local actual.

## Descargar y leer el QR

1. Abra **Certificados**, seleccione su comunidad y busque el RUT o identificador registrado.
2. Elija un certificado y pulse **Emitir y descargar PDF**. La búsqueda y la selección no generan PDFs por sí solas.
3. El documento muestra **Firma del sistema**, código, huella y fecha de firma, sin la frase «hora del servidor».
4. Escanee el QR para leer la ficha de la comunidad emisora. Es una tarjeta **vCard 3.0** dentro del código: funciona sin publicar una web o acceder a una dirección local desde otro dispositivo.

La ficha incluye el nombre, tipo y cantidad de unidades registrados. El RUT, domicilio y ciudad de la comunidad se incluyen únicamente cuando existen en su ficha de emisión, no a partir del domicilio personal de un propietario. También contiene la referencia del documento. No incluye residentes, responsables particulares, saldos, contraseñas o claves.

El QR toma la capacidad y ficha vigentes de la comunidad seleccionada. Omite RUT, domicilio o ciudad ausentes, sin completarlos con datos personales de terceros o hechos inventados. Los recuentos de cargas históricas no son configuración que deba restaurarse; ver [datos y documentos](PRODUCTION_READINESS.md#datos-y-documentos).

Los controles de identidad/procedencia no convierten un código reservado en una cédula legal. El lote `PRUEBA-PROP-001` y sus vinculaciones fue eliminado posteriormente por el reinicio explícito del usuario; no se borró por cambiar la presentación ni debe restaurarse automáticamente. Los nuevos RUT sintéticos no acreditan verificación legal.

## Integridad y alcance de la firma

El PDF contiene una firma **CMS/PKCS#7 con SHA-256**, no una imagen que la simula. Alterar sus bytes invalida la comprobación criptográfica. Para comprobarla se debe abrir el **PDF original** con un lector que valide firmas; el QR muestra la comunidad, no valida por sí solo el archivo.

El certificado autofirmado identifica al sistema, con la comunidad registrada en su organización y claves separadas por comunidad. No se presenta como una firma contratada ni se declara acreditación de identidad o FEA. El lector puede requerir una decisión de confianza para ese certificado. Referencia técnica/legal general: [Entidad Acreditadora de Chile](https://www.entidadacreditadora.gob.cl/preguntas-frecuentes).

Las claves del sistema se mantienen solo en memoria y se renuevan al reiniciar o al vencer. El PDF incorpora su certificado público, por lo que la integridad del archivo original puede comprobarse después. La fecha de corte financiera sigue proviniendo de la base y no cambia por la hora de firma.

## Certificado propio por comunidad — activación aplazada

La opción permanece en **Administrar comunidades → Configurar firma electrónica**, solo para superadministrador. Cuando corresponda:

1. El operador habilita un almacén privado y cifrado.
2. El superadministrador completa la ficha real del emisor y responsable.
3. Adjunta un PKCS#12 `.p12/.pfx` de hasta 1 MB, RSA protegido de 2048–8192 bits, vigente y apto para firma, con su contraseña.
4. Confirma que verificó el titular y su autorización para firmar automáticamente en esa comunidad, y pulsa **Guardar y activar**.

Las siguientes emisiones con identidad legal utilizan ese certificado. Los identificadores reservados mantienen el sello del sistema, no utilizan una credencial personal contratada. Una configuración propia activa pero corrupta, vencida o vinculada a otro responsable bloquea la emisión, sin degradación silenciosa. **Actualizar estado** solo consulta la configuración; **Desactivar firma** vuelve al sello del sistema, sin eliminar documentos anteriores ni revocar un certificado ante su proveedor. Los controles mantienen su bloqueo cuando el almacenamiento de credenciales propias no está disponible.

La contraseña no se guarda en almacenamiento del navegador ni se devuelve al consultar. El formulario se limpia al terminar un intento. Los guardados idénticos son repetibles y las versiones/responsables diferentes producen conflicto, sin sobrescribirse. Se conservan bloqueos compartidos de formularios y validación de sesión/CSRF.

## Preparación del servidor — solo al habilitar credenciales propias

- **Node.js 22 o posterior**.
- **`CERTIFICATE_SIGNING_MASTER_KEY`**: 32 bytes aleatorios como **64 caracteres hexadecimales**, suministrados por el gestor de secretos o entorno privado. No copiar valores de ejemplo ni compartirlo en el chat.
- **`CERTIFICATE_SIGNING_DIRECTORY`**: volumen privado persistente, predeterminado `backend/private/certificate-signatures/`, fuera de `frontend/` y de las cargas. Restrinja permisos/ACL al usuario del servicio; en Windows, el modo Unix no reemplaza una ACL adecuada.
- **HTTPS** fuera de loopback. La pantalla recibe archivos/contraseñas solo con scripts y estilos locales, sin CDN ejecutable, y CSP de scripts propios.
- Todas las instancias deben compartir el mismo volumen privado y la misma clave. Los archivos efímeros o diferentes por réplica no son una configuración compartida.
- Respaldar archivos cifrados y clave por canales protegidos separados. Los respaldos anteriores de PostgreSQL no incluyen estas credenciales. No cambiar la clave sin una migración controlada.

Las credenciales y autorización se cifran con **AES-256-GCM**, IV aleatorio de 12 bytes, etiqueta de 16 bytes y UUID de comunidad como dato autenticado. La escritura es atómica/versionada; guarda último actor y fecha, no un historial inmutable de revocación. Los `.p12/.pfx` y el directorio privado están excluidos de Git y deben excluirse también de ZIPs de código fuente.

Token/HSM, OTP, cadena de confianza, revocación OCSP/CRL, sello de tiempo y requisitos del receptor requieren la integración y revisión específicas de su proveedor. No se simulan mediante una imagen o atribuyendo identidad acreditada al sello local.

No se generaron credenciales contratadas o una clave maestra para esta instalación, ni se aplicó DDL o cambios de cuentas, autorizaciones, historial o valores financieros. Los PDFs anteriores cargados siguen originales. Evidencia de integridad, aislamiento y lectura del QR en la [guía de pruebas](testing-strategy.md).
