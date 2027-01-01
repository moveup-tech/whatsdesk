# Changelog

Todas as mudanças relevantes do WhatsDesk ficam registradas aqui.
O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/)
e o projeto usa [versionamento semântico](https://semver.org/lang/pt-BR/).

## [0.2.1] - 2027-01-01

### Corrigido

- Tela de uma conta em branco ("Carregando o WhatsApp…") ao abrir o app ou no
  modo lado a lado: a conta agora aparece já na posição certa.
- Se o processo do navegador de uma conta parar, a conta é recarregada sozinha;
  o botão "Recarregar" também passa a funcionar nesse caso.
- Linux: vídeos dos status que ficavam pixelados, travavam ou não tocavam.
- Linux: áudio e vídeo no AppImage, que agora traz os componentes do GStreamer
  (incluindo o decodificador H.264); o pacote `.deb` passa a depender de
  `gstreamer1.0-libav` e `gstreamer1.0-plugins-bad`.

## [0.2.0] - 2026-12-31

### Adicionado

- Ícone na bandeja do sistema com menu Mostrar, Ocultar e Sair (no Windows,
  clique esquerdo mostra ou esconde a janela).
- Fechar a janela esconde o app na bandeja: as contas continuam conectadas e
  as notificações continuam chegando.
- Instância única: abrir o app de novo traz a janela que já está aberta.

### Corrigido

- No Linux, o atalho criado pelo app fica escondido do menu quando já existe
  outro (pacote `.deb`/`.rpm` ou AppImageLauncher), evitando "WhatsDesk (2)".

## [0.1.0] - 2026-12-31

### Adicionado

- Várias contas do WhatsApp conectadas ao mesmo tempo, cada uma com sessão
  isolada, conectadas pelo QR Code e mantidas entre aberturas do app.
- Modo **Abas**: uma aba por conta, com contador de mensagens não lidas.
- Modo **Lado a lado**: escolha quantas contas aparecem, em colunas ou linhas;
  arraste a divisória para aumentar uma conta e diminuir a vizinha (duplo
  clique iguala).
- Tema do sistema, claro ou escuro, aplicado também ao WhatsApp Web.
- Notificações nativas do sistema com o nome da conta, com opção de desligar.
- Gerenciar conta: renomear, recarregar e remover (apaga a sessão local).
- Links externos abrem no navegador padrão.
- Ícone na barra de tarefas e nas notificações no Linux (GNOME/Wayland).
- Instaladores para Windows (`.exe` e `.msi`) e Linux (`.AppImage`, `.deb` e
  `.rpm`) gerados pelo GitHub Actions a cada tag `vX.Y.Z`.

[0.2.1]: https://github.com/moveup-tech/whatsdesk/releases/tag/v0.2.1
[0.2.0]: https://github.com/moveup-tech/whatsdesk/releases/tag/v0.2.0
[0.1.0]: https://github.com/moveup-tech/whatsdesk/releases/tag/v0.1.0
