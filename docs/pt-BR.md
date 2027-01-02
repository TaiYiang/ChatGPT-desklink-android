# Guia do ChatGPT DeskLink para Windows e Android

[简体中文](../README.md) · [繁體中文](zh-TW.md) · [English](en.md) · [한국어](ko.md) · [Español](es.md) · [Français](fr.md) · [Deutsch](de.md) · **Português (Brasil)** · [Русский](ru.md)

Acompanhe uma tarefa do Codex pelo celular e continue a conversa original. O DeskLink é uma ferramenta independente de terceiros. Ele sincroniza os projetos e as conversas não arquivadas que o Codex consegue ler no PC. As conversas comuns do ChatGPT na nuvem ficam fora da sincronização.

**[Windows x64 (MSI)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/ChatGPT-DeskLink-Windows-x64.msi)** · **[Android (APK)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/DeskLink-Android.apk)** · [Hashes SHA-256](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/SHA256SUMS.txt) · [Todas as versões](https://github.com/TaiYiang/ChatGPT-desklink-android/releases)

## Instale nos dois dispositivos

As interfaces estão em chinês simplificado. Este guia mantém os nomes dos botões como aparecem na tela. Baixe o MSI e o APK da mesma versão. Desde a versão 0.13.0, o código do Windows, do Android e do servidor de retransmissão está disponível sob a [licença MIT](../LICENSE). Consulte o [guia de compilação](../BUILD.md).

- **Windows 10 ou 11 x64** — Confira se o Codex funciona. O MSI **não tem assinatura do fornecedor**. Verifique a origem e o arquivo conforme as instruções no fim da página antes de instalar. Procure **ChatGPT多端互联** no menu Iniciar. A instalação vale para o usuário atual. Você não precisa criar uma conta do DeskLink nem instalar Node.js ou uma CLI.
- **Android 8.0 ou superior** — Abra o APK em Downloads e siga as instruções. Se o GitHub estiver indisponível, use o [link alternativo do Android 0.13.0](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.13.0.apk). Para ler códigos de rede local com IPv6, atualize primeiro o aplicativo do celular para a versão 0.12.2 ou superior.

## 1. Gere o código de pareamento no PC

Escolha a conexão em **①**.

- **Mesma rede Wi-Fi de confiança** — Selecione `局域网连接` (rede local). A conexão dispensa servidor intermediário e continua local mesmo se houver falha.
- **Dados móveis ou outra rede** — Selecione `远程连接` (conexão remota, opção padrão). Informe a URL e a chave do seu servidor de retransmissão HTTPS. Os dois dispositivos precisam ter acesso ao servidor. O instalador não inclui a chave. Depois de gerar o código, o Windows guarda a chave criptografada para o usuário atual. Use `更改配置` para alterar a configuração.

**Pareie apenas um celular de confiança.** Ele terá acesso aos nomes e ao conteúdo de todos os projetos e conversas não arquivadas, inclusive as futuras. Também poderá enviar mensagens e executar tarefas. A busca no PC só filtra a lista exibida. Clique em **②** `生成配对码 · 同步全部项目` (gerar código para todos os projetos) e confira as permissões.

![Seleção da conexão no canto superior direito e botão para gerar o código no canto inferior direito](../images/desktop.png)

## 2. Escaneie o código e confira os números

1. Em `连接` (Conexão), toque em `扫码连接` (Escanear), permita o uso da câmera e leia o QR Code do PC em até **3 minutos**. Toque na imagem da câmera para ajustar o foco.
2. Compare os seis dígitos em até **2 minutos**. Clique em `数字一致，允许连接` (Permitir conexão) no PC apenas se todos forem iguais. Se houver diferença, cancele e gere outro código. Nunca compartilhe o QR Code ou os dígitos. Os números da ilustração são um exemplo.
3. Abra `会话` (Conversas), escolha o projeto e a conversa. Mantenha o PC ativo e o Codex e o DeskLink abertos.

![No celular, escaneie o código, compare os dígitos e abra uma conversa](../images/mobile.png)

## No celular

| Ação | Como fazer |
| --- | --- |
| Acompanhar tarefas | `会话` inclui as conversas inativas. A lista é atualizada a cada dois segundos aproximadamente. `最新完成` indica a tarefa concluída mais recentemente. |
| Enviar | Toque em ↑ para enviar na hora. Use `图片` (imagem) ou `文件` (arquivo) para anexar um único arquivo não vazio de até 12 MiB. O PC o mantém em `%LOCALAPPDATA%\DeskLink\Inbox`. |
| Retirar da fila | Durante uma tarefa, a próxima mensagem entra na fila. `撤回排队消息` permite retirar mensagens deste pareamento que ainda estão na fila. Aguarde a confirmação do PC. Arquivos já enviados permanecem no disco. |
| Interromper | Limpe o campo de texto, toque em ■ se aparecer e confira o título. As ações já executadas permanecem em vigor. |
| Trocar de modelo ou compactar o contexto | Quando a tarefa terminar, use `切换模型` ou `压缩`. Se houver títulos repetidos ou o botão estiver indisponível, use o PC. |
| Responder a perguntas | Em `待确认` (aguardando confirmação), selecione as respostas e confirme. Use o PC para texto livre, permissões e aprovações do sistema. |
| Escolher o tema | Em `连接` → `主题`, selecione sistema, claro ou escuro. As preferências são independentes em cada dispositivo. |

As ações podem executar ferramentas e consumir a cota do modelo. Em caso de dúvida, confira a conversa no PC antes de reenviar. Normalmente o aplicativo mantém a tela e o rascunho ao voltar do segundo plano. Se o Android encerrar o processo, você poderá perder o rascunho e precisar repetir o pareamento.

## Atualizar e desconectar

- Salve os rascunhos. No Android, toque em `连接` → `检查并安装更新`. O aplicativo consulta o Pages e o GitHub e verifica o pacote e a assinatura. Confirme a instalação no Android.
- No Windows v0.13.0, × e Alt+F4 ocultam a janela na área de notificação. O compartilhamento continua ativo. Clique duas vezes no ícone para voltar ou use o botão direito para interromper o compartilhamento ou sair.
- Para encerrar o acesso, clique em `停止连接` no PC. No celular, `断开连接` remove o pareamento e apaga os rascunhos não enviados. Se a rede cair, confira no PC se o compartilhamento terminou.
- Para atualizar o DeskLink no Windows, encerre o compartilhamento, saia do aplicativo, instale o novo MSI e faça o pareamento novamente.

## Conexão e verificação dos arquivos

- **Wi-Fi** — Ative o Wi-Fi e confirme que os dispositivos podem se comunicar. Enquanto o código estiver na tela, toque em `用浏览器检测`. A resposta `desklink-ok` confirma apenas o acesso via IPv4. Se falhar, confira as permissões em `打开应用设置`, o isolamento da rede de convidados e o firewall do Windows. Gere outro código após trocar de rede.
- **Acesso remoto** — Confira a URL do servidor, o certificado e a hora do celular. Respeite os alertas de certificado. Toque em `重试连接` para tentar de novo. Se mudar o modo de conexão, escaneie um novo código.
- **Arquivos** — Abra o PowerShell na pasta de downloads e execute os comandos abaixo. Compare cada resultado com `SHA256SUMS.txt` da mesma versão. O hash confirma apenas a integridade do arquivo. Se houver diferença, interrompa a instalação.

```powershell
Get-FileHash .\ChatGPT-DeskLink-Windows-x64.msi -Algorithm SHA256
Get-FileHash .\DeskLink-Android.apk -Algorithm SHA256
```
