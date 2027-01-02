# Guide de ChatGPT DeskLink pour Windows et Android

[简体中文](../README.md) · [繁體中文](zh-TW.md) · [English](en.md) · [한국어](ko.md) · [Español](es.md) · **Français** · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md) · [Русский](ru.md)

Suivez une tâche Codex depuis votre téléphone et reprenez la conversation d’origine. DeskLink est un outil tiers indépendant. Il synchronise les projets et conversations non archivées accessibles à Codex sur votre PC. Les conversations ordinaires de ChatGPT dans le cloud restent hors de ce périmètre.

**[Windows x64 (MSI)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/ChatGPT-DeskLink-Windows-x64.msi)** · **[Android (APK)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/DeskLink-Android.apk)** · [Empreintes SHA-256](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/SHA256SUMS.txt) · [Toutes les versions](https://github.com/TaiYiang/ChatGPT-desklink-android/releases)

## Installer les deux applications

Les interfaces sont en chinois simplifié. Ce guide reprend les libellés visibles à l’écran. Téléchargez le MSI et l’APK de la même version. Depuis la version 0.13.0, le code de Windows, d’Android et du relais est disponible sous [licence MIT](../LICENSE). Consultez le [guide de compilation](../BUILD.md).

- **Windows 10 ou 11 x64** — Vérifiez que Codex fonctionne. Le MSI **ne porte pas de signature d’éditeur**. Vérifiez sa provenance et son empreinte selon les instructions en fin de page avant de l’installer. Recherchez **ChatGPT多端互联** dans le menu Démarrer. L’installation concerne l’utilisateur actuel. Aucun compte DeskLink, outil en ligne de commande ou ajout de Node.js n’est nécessaire.
- **Android 8.0 ou version ultérieure** — Ouvrez l’APK depuis Téléchargements et suivez les indications. Si GitHub est inaccessible, utilisez le [miroir Android 0.13.0](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.13.0.apk). Pour lire les codes de réseau local avec IPv6, installez d’abord la version 0.12.2 ou ultérieure sur le téléphone.

## 1. Générer le code sur le PC

Choisissez le mode de connexion en **①**.

- **Même réseau Wi-Fi de confiance** — Sélectionnez `局域网连接` (réseau local). Aucun relais n’est nécessaire. La connexion reste locale même en cas d’échec.
- **Données mobiles ou autre réseau** — Sélectionnez `远程连接` (connexion à distance, par défaut). Saisissez l’URL et la clé de votre relais HTTPS, accessible aux deux appareils. La clé est à fournir séparément. Une fois le code généré, Windows enregistre la clé sous forme chiffrée pour l’utilisateur actuel. Pour la modifier, cliquez sur `更改配置`.

**Associez uniquement un téléphone de confiance.** Il pourra consulter les noms et contenus de tous les projets et conversations non archivées, y compris les nouvelles, envoyer des messages et lancer des tâches. La recherche sur le PC filtre uniquement l’affichage. Cliquez sur **②** `生成配对码 · 同步全部项目` (générer un code pour tous les projets) et vérifiez les droits accordés.

![Sélecteur de connexion en haut à droite et bouton de génération du code en bas à droite](../images/desktop.png)

## 2. Scanner le code et comparer les chiffres

1. Dans `连接` (Connexion), touchez `扫码连接` (Scanner). Autorisez la caméra et scannez le QR code du PC dans les **3 minutes**. Touchez l’aperçu pour refaire la mise au point.
2. Comparez les six chiffres dans les **2 minutes**. Cliquez sur `数字一致，允许连接` (Autoriser) sur le PC uniquement si les deux séries sont identiques. Sinon, annulez et générez un nouveau code. Gardez le QR code et les chiffres confidentiels. L’illustration montre un exemple.
3. Ouvrez `会话` (Conversations), puis un projet et une conversation. Gardez le PC éveillé avec Codex et DeskLink ouverts.

![Sur Android, scanner le code, vérifier les chiffres et ouvrir un projet](../images/mobile.png)

## Utiliser le téléphone

| Action | Marche à suivre |
| --- | --- |
| Suivre les tâches | `会话` inclut les conversations inactives. La liste s’actualise environ toutes les deux secondes. `最新完成` indique la dernière tâche terminée. |
| Envoyer | Touchez ↑ pour envoyer immédiatement. Joignez un seul fichier non vide de 12 MiB maximum via `图片` (image) ou `文件` (fichier). Le PC le conserve dans `%LOCALAPPDATA%\DeskLink\Inbox`. |
| Retirer un message | Pendant une tâche, le message suivant rejoint la file d’attente. `撤回排队消息` permet de retirer les messages encore en attente envoyés depuis cette association. Attendez la confirmation du PC. Les fichiers transférés restent sur le disque. |
| Arrêter une tâche | Videz la zone de saisie, touchez ■ si le bouton apparaît et vérifiez le titre. Les actions déjà effectuées restent en vigueur. |
| Changer de modèle ou compacter le contexte | Une fois la tâche terminée, utilisez `切换模型` ou `压缩`. Si plusieurs titres sont identiques ou si le bouton manque, utilisez le PC. |
| Répondre | Dans `待确认` (en attente), choisissez les réponses et confirmez. Traitez le texte libre, les permissions et les autorisations système sur le PC. |
| Choisir le thème | Dans `连接` → `主题`, choisissez système, clair ou sombre. Les appareils gardent des réglages distincts. |

Les actions peuvent lancer des outils et consommer votre quota. En cas de doute sur un envoi, vérifiez la conversation sur le PC avant de réessayer. L’application conserve normalement la page et le brouillon en arrière-plan. Si Android ferme le processus, le brouillon risque d’être perdu et une nouvelle association peut être nécessaire.

## Mettre à jour ou déconnecter

- Enregistrez vos brouillons. Sur Android, touchez `连接` → `检查并安装更新`. L’application interroge Pages et GitHub, puis vérifie le fichier et la signature. Confirmez l’installation dans Android.
- Sous Windows v0.13.0, × et Alt+F4 masquent la fenêtre dans la zone de notification. Le partage reste actif. Double-cliquez sur l’icône pour rétablir la fenêtre ou faites un clic droit pour arrêter le partage ou quitter.
- Pour mettre fin à l’accès, cliquez sur `停止连接` sur le PC. Sur le téléphone, `断开连接` efface l’association et les brouillons non envoyés. Après une coupure réseau, vérifiez sur le PC que le partage est arrêté.
- Pour mettre à jour DeskLink sous Windows, arrêtez le partage, quittez DeskLink, installez le nouveau MSI et associez à nouveau les appareils.

## Dépannage et vérification

- **Wi-Fi** — Activez le Wi-Fi et vérifiez que les appareils peuvent communiquer. Pendant que le code est affiché, touchez `用浏览器检测`. La réponse `desklink-ok` confirme seulement l’accès en IPv4. En cas d’échec, vérifiez les permissions dans `打开应用设置`, l’isolation du réseau invité et le pare-feu Windows. Générez un nouveau code après un changement de réseau.
- **Accès à distance** — Vérifiez l’URL du relais, le certificat et l’heure du téléphone. Tenez compte des alertes de certificat. Touchez `重试连接` pour réessayer. Si vous changez de mode, scannez un nouveau code.
- **Fichiers** — Dans le dossier de téléchargement, lancez ces commandes PowerShell. Comparez chaque empreinte avec `SHA256SUMS.txt` de la même version. Une correspondance confirme uniquement l’intégrité du fichier. En cas de différence, interrompez l’installation.

```powershell
Get-FileHash .\ChatGPT-DeskLink-Windows-x64.msi -Algorithm SHA256
Get-FileHash .\DeskLink-Android.apk -Algorithm SHA256
```
