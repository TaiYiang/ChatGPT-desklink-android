# ChatGPT DeskLink für Windows und Android

[简体中文](../README.md) · [繁體中文](zh-TW.md) · [English](en.md) · [한국어](ko.md) · [Español](es.md) · [Français](fr.md) · **Deutsch** · [Português (Brasil)](pt-BR.md) · [Русский](ru.md)

Verfolge Codex-Aufgaben auf dem Smartphone und schreibe im ursprünglichen Chat weiter. DeskLink ist ein unabhängig entwickeltes Drittanbieterprogramm. Es synchronisiert Projekte und nicht archivierte Chats, die Codex auf deinem PC lesen kann. Reguläre ChatGPT-Chats in der Cloud sind davon ausgenommen.

**[Windows x64 (MSI)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/ChatGPT-DeskLink-Windows-x64.msi)** · **[Android (APK)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/DeskLink-Android.apk)** · [SHA-256-Prüfsummen](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/SHA256SUMS.txt) · [Alle Versionen](https://github.com/TaiYiang/ChatGPT-desklink-android/releases)

## Beide Apps installieren

Die Benutzeroberfläche ist auf Chinesisch (Kurzzeichen). Die Anleitung zeigt die Schaltflächen mit ihrer Originalbeschriftung. Lade MSI und APK aus derselben Version herunter. Ab v0.13.0 steht der Quellcode für Windows, Android und den Relay-Server unter der [MIT-Lizenz](../LICENSE). Siehe [Build-Anleitung](../BUILD.md).

- **Windows 10 oder 11 x64** — Prüfe zuerst, ob Codex funktioniert. Das MSI-Paket ist **nicht vom Herausgeber signiert**. Prüfe vor der Installation die Quelle und die Datei wie unten beschrieben. Suche anschließend im Startmenü nach **ChatGPT多端互联**. Die Installation gilt für das aktuelle Benutzerkonto. Du brauchst weder ein DeskLink-Konto noch eine separate Installation von Node.js oder einer CLI.
- **Android ab 8.0** — Öffne die APK in den Downloads und folge den Anweisungen. Falls GitHub nicht erreichbar ist, nutze den [alternativen Download für Android 0.13.0](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.13.0.apk). Für LAN-Codes mit IPv6-Adresse muss auf dem Smartphone mindestens Version 0.12.2 installiert sein.

## 1. Kopplungscode am PC erstellen

Wähle bei **①** die Verbindungsart aus.

- **Gleiches vertrauenswürdiges WLAN** — Wähle `局域网连接` (lokales Netzwerk). Du brauchst keinen Relay-Server. Auch bei einem Fehler bleibt die Verbindung lokal.
- **Mobilfunk oder anderes Netzwerk** — Wähle `远程连接` (Fernzugriff, voreingestellt). Gib die URL und den Schlüssel deines HTTPS-Relay-Servers ein. Beide Geräte müssen ihn erreichen können. Der Schlüssel ist separat erforderlich. Sobald der Code erfolgreich erstellt wurde, speichert Windows den Schlüssel verschlüsselt für das aktuelle Benutzerkonto. Mit `更改配置` änderst du die Einstellungen.

**Kopple nur ein vertrauenswürdiges Smartphone.** Es erhält Zugriff auf die Namen und Inhalte aller Projekte und nicht archivierten Chats, einschließlich künftiger Chats. Es kann Nachrichten senden und Aufgaben starten. Die Suche am PC filtert nur die Anzeige. Klicke bei **②** auf `生成配对码 · 同步全部项目` (Code für alle Projekte erstellen) und prüfe die Freigabe.

![Windows-Fenster mit Verbindungsauswahl oben rechts und Schaltfläche für den Code unten rechts](../images/desktop.png)

## 2. Code scannen und Ziffern vergleichen

1. Tippe unter `连接` (Verbindung) auf `扫码连接` (Scannen). Erlaube den Kamerazugriff und scanne den QR-Code innerhalb von **3 Minuten**. Tippe zum Fokussieren auf das Kamerabild.
2. Vergleiche innerhalb von **2 Minuten** alle sechs Ziffern. Klicke am PC nur bei vollständiger Übereinstimmung auf `数字一致，允许连接` (Verbindung zulassen). Bei Abweichungen brich ab und erstelle einen neuen Code. Halte QR-Code und Ziffern geheim. Die Abbildung zeigt Beispielwerte.
3. Wähle unter `会话` (Chats) ein Projekt und einen Chat. Lass Codex und DeskLink geöffnet und verhindere, dass der PC in den Ruhezustand wechselt.

![Android zeigt den Scan, den Ziffernvergleich und die Projektauswahl](../images/mobile.png)

## Bedienung am Smartphone

| Aufgabe | Vorgehen |
| --- | --- |
| Fortschritt prüfen | `会话` enthält auch inaktive Chats. Die Liste wird etwa alle zwei Sekunden aktualisiert. `最新完成` markiert die zuletzt abgeschlossene Aufgabe. |
| Senden | Tippe zum sofortigen Senden auf ↑. Über `图片` (Bild) oder `文件` (Datei) kannst du eine nicht leere Datei mit bis zu 12 MiB anhängen. Der PC speichert sie in `%LOCALAPPDATA%\DeskLink\Inbox`. |
| Nachricht zurückziehen | Während einer Aufgabe kommt die nächste Nachricht in die Warteschlange. `撤回排队消息` zieht noch wartende Nachrichten der aktuellen Kopplung zurück. Warte auf die Bestätigung des PCs. Hochgeladene Dateien bleiben erhalten. |
| Aufgabe stoppen | Leere das Eingabefeld, tippe auf ■, sofern sichtbar, und prüfe den Titel. Bereits ausgeführte Aktionen bleiben bestehen. |
| Modell wechseln oder Kontext komprimieren | Nutze nach Abschluss der Aufgabe `切换模型` oder `压缩`. Bei gleichen Titeln oder fehlender Schaltfläche verwende den PC. |
| Fragen beantworten | Unter `待确认` (Bestätigung ausstehend) kannst du Antworten auswählen und bestätigen. Freitext, Berechtigungen und Systemfreigaben bearbeitest du am PC. |
| Design ändern | Wähle unter `连接` → `主题` zwischen System, Hell und Dunkel. Beide Geräte speichern die Auswahl getrennt. |

Aktionen können Werkzeuge ausführen und Modellkontingent verbrauchen. Prüfe bei unklarer Zustellung vor dem erneuten Senden den Chat am PC. Beim Wechsel zurück zur App bleiben Seite und Entwurf normalerweise erhalten. Wenn Android den Prozess beendet, kann der Entwurf verloren gehen und eine erneute Kopplung nötig sein.

## Aktualisieren und trennen

- Sichere deine Entwürfe. Tippe unter Android auf `连接` → `检查并安装更新`. Die App fragt Pages und GitHub ab und prüft Paket und Signatur. Bestätige die Installation in Android.
- Unter Windows v0.13.0 blenden × und Alt+F4 das Fenster aus. Die Freigabe bleibt aktiv. Ein Doppelklick auf das Symbol im Infobereich öffnet das Fenster wieder. Per Rechtsklick kannst du die Freigabe oder die App beenden.
- Klicke zum Beenden der Freigabe am PC auf `停止连接`. Auf dem Smartphone löscht `断开连接` die Kopplung und ungesendete Entwürfe. Prüfe nach einem Netzausfall am PC, ob die Freigabe beendet ist.
- Für ein Update unter Windows beendest du die Freigabe und DeskLink, installierst das neue MSI-Paket und koppelst die Geräte erneut.

## Fehlerbehebung und Dateiprüfung

- **WLAN** — Schalte WLAN ein und prüfe, ob die Geräte miteinander kommunizieren können. Tippe bei sichtbarem Code auf `用浏览器检测`. Die Antwort `desklink-ok` bestätigt nur die Erreichbarkeit über IPv4. Prüfe andernfalls unter `打开应用设置` die Netzwerkberechtigungen, außerdem die Geräteisolierung im Gastnetz und die Windows-Firewall. Erstelle nach einem Netzwechsel einen neuen Code.
- **Fernzugriff** — Prüfe Relay-URL, Zertifikat und Uhrzeit des Smartphones. Beachte Zertifikatswarnungen. Versuche es mit `重试连接` erneut. Scanne nach einem Wechsel der Verbindungsart einen neuen Code.
- **Dateien** — Führe diese PowerShell-Befehle im Downloadordner aus. Vergleiche jeden Wert mit `SHA256SUMS.txt` derselben Version. Eine Übereinstimmung bestätigt nur die Dateiintegrität. Brich die Installation bei Abweichungen ab.

```powershell
Get-FileHash .\ChatGPT-DeskLink-Windows-x64.msi -Algorithm SHA256
Get-FileHash .\DeskLink-Android.apk -Algorithm SHA256
```
