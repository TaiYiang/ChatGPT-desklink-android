# Guía de ChatGPT DeskLink para Windows y Android

[简体中文](../README.md) · [繁體中文](zh-TW.md) · [English](en.md) · [한국어](ko.md) · **Español** · [Français](fr.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md) · [Русский](ru.md)

Consulta el progreso de una tarea de Codex desde el móvil y continúa la conversación original. DeskLink es una herramienta independiente de terceros. Sincroniza los proyectos y las conversaciones sin archivar que Codex puede leer en tu PC. Los chats habituales de ChatGPT en la nube quedan fuera de la sincronización.

**[Windows x64 (MSI)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/ChatGPT-DeskLink-Windows-x64.msi)** · **[Android (APK)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/DeskLink-Android.apk)** · [Sumas SHA-256](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/SHA256SUMS.txt) · [Todas las versiones](https://github.com/TaiYiang/ChatGPT-desklink-android/releases)

## Instala las dos aplicaciones

La interfaz está en chino simplificado. Esta guía conserva los nombres de los botones para ayudarte a encontrarlos. Descarga el MSI y el APK de la misma versión. Desde v0.13.0, el código de Windows, Android y el servidor de retransmisión se publica con [licencia MIT](../LICENSE). Consulta la [guía de compilación](../BUILD.md).

- **Windows 10 u 11 x64** — Comprueba que Codex funciona. El MSI **carece de firma del editor**. Verifica el origen y el archivo según las instrucciones del final antes de instalarlo. Busca **ChatGPT多端互联** en Inicio. Se instala para el usuario actual, sin necesidad de crear una cuenta de DeskLink ni de instalar Node.js o una CLI.
- **Android 8.0 o posterior** — Abre el APK desde Descargas y sigue las indicaciones. Si GitHub no está disponible, usa la [descarga alternativa de Android 0.13.0](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.13.0.apk). Para leer códigos de red local con IPv6, actualiza primero la aplicación del móvil a la versión 0.12.2 o posterior.

## 1. Genera el código en el PC

Elige el tipo de conexión en **①**.

- **Misma red Wi-Fi de confianza** — Selecciona `局域网连接` (red local). No requiere servidor de retransmisión. Si falla, la aplicación permanece en la red local.
- **Datos móviles u otra red** — Elige `远程连接` (conexión remota, opción predeterminada). Introduce la URL y la clave de tu servidor de retransmisión HTTPS. Ambos dispositivos deben poder acceder a él. La clave se proporciona por separado. Al generar el código correctamente, Windows la guarda cifrada para el usuario actual. Puedes cambiarla en `更改配置`.

**Vincula solo un móvil de confianza.** Podrá ver los nombres y el contenido de todos los proyectos y conversaciones sin archivar, incluidas las futuras, enviar mensajes y ejecutar tareas. La búsqueda del PC solo filtra la lista. Pulsa **②** `生成配对码 · 同步全部项目` (generar código para todos los proyectos) y revisa el alcance del acceso.

![Selector de conexión arriba a la derecha y botón para generar el código abajo a la derecha](../images/desktop.png)

## 2. Escanea y compara los números

1. En `连接` (Conexión), toca `扫码连接` (Escanear), permite el acceso a la cámara y escanea el QR del PC en **3 minutos**. Toca la vista previa para enfocar.
2. Compara las seis cifras en **2 minutos**. Solo si coinciden todas, pulsa `数字一致，允许连接` (Permitir conexión) en el PC. Si difieren, cancela y genera otro código. Nunca compartas el QR ni las cifras. Las de la imagen son un ejemplo.
3. En `会话` (Conversaciones), abre un proyecto y una conversación. Mantén el PC activo con Codex y DeskLink abiertos.

![Pasos en Android para escanear, comparar las cifras y abrir una conversación](../images/mobile.png)

## Desde el móvil

| Acción | Cómo hacerlo |
| --- | --- |
| Ver el progreso | `会话` incluye conversaciones inactivas. La lista se actualiza aproximadamente cada dos segundos. `最新完成` marca la última tarea terminada. |
| Enviar | Toca ↑ para enviar al instante. Usa `图片` (imagen) o `文件` (archivo) para adjuntar un archivo no vacío de hasta 12 MiB. El PC lo conserva en `%LOCALAPPDATA%\DeskLink\Inbox`. |
| Retirar un mensaje | Durante una tarea, el siguiente mensaje queda en cola. `撤回排队消息` permite retirar mensajes de la vinculación actual que sigan en cola. Espera la confirmación del PC. Los archivos ya subidos se conservan. |
| Detener | Vacía el campo de texto, toca ■ si aparece y comprueba el título. Las acciones ya realizadas se mantienen. |
| Cambiar de modelo o compactar el contexto | Cuando termine la tarea, toca `切换模型` o `压缩`. Si hay títulos duplicados o falta el botón, usa el PC. |
| Responder preguntas | En `待确认` (pendiente), elige y confirma las respuestas. Usa el PC para texto libre, permisos y autorizaciones del sistema. |
| Cambiar el tema | En `连接` → `主题` elige entre sistema, claro y oscuro. Cada dispositivo guarda su preferencia. |

Las acciones pueden ejecutar herramientas y consumir cuota del modelo. Si tienes dudas sobre la entrega, revisa la conversación del PC antes de reenviar. Al volver a la aplicación normalmente se conservan la página y el borrador. Si Android cierra el proceso, puedes perder el borrador y tener que vincular de nuevo.

## Actualizar y desconectar

- Guarda tus borradores. En Android pulsa `连接` → `检查并安装更新`. La aplicación consulta Pages y GitHub y verifica el paquete y la firma. Confirma la instalación en Android.
- En Windows v0.13.0, × y Alt+F4 ocultan la ventana en la bandeja del sistema. El acceso sigue activo. Haz doble clic en el icono para volver o usa el botón derecho para detener el acceso o salir.
- Para finalizar el acceso, pulsa `停止连接` en el PC. En el móvil, `断开连接` borra la vinculación y los borradores sin enviar. Si se interrumpe la red, comprueba en el PC que se haya detenido el acceso.
- Para actualizar Windows, detén la conexión, sal de DeskLink, instala el nuevo MSI y vuelve a vincular el móvil.

## Conexión y verificación de archivos

- **Wi-Fi** — Activa la Wi-Fi y comprueba que ambos dispositivos puedan comunicarse. Mientras aparezca el código, toca `用浏览器检测`. La respuesta `desklink-ok` solo confirma el acceso por IPv4. Si falla, revisa los permisos en `打开应用设置`, el aislamiento de la red de invitados y el cortafuegos de Windows. Genera otro código al cambiar de red.
- **Conexión remota** — Comprueba la URL, el certificado y la hora del móvil. Respeta las alertas de certificado. Pulsa `重试连接` para reintentar. Si cambias de modo, escanea otro código.
- **Archivos** — Abre PowerShell en la carpeta de descarga y ejecuta estos comandos. Compara cada resultado con `SHA256SUMS.txt` de la misma versión. La suma solo confirma que el archivo coincide. Si algún valor difiere, detén la instalación.

```powershell
Get-FileHash .\ChatGPT-DeskLink-Windows-x64.msi -Algorithm SHA256
Get-FileHash .\DeskLink-Android.apk -Algorithm SHA256
```
