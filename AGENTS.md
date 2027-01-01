# WhatsDesk — instruções do projeto

Grupo: `moveup`. Projeto: `src/projects/moveup/whatsdesk`.

App desktop (Linux e Windows) que mantém várias contas do WhatsApp Web
conectadas ao mesmo tempo, em abas ou lado a lado com divisórias
redimensionáveis, com tema claro/escuro e notificações nativas.

## Arquitetura

- **Tauri v2** com a feature `unstable` (várias webviews numa mesma janela:
  `Window::add_child`).
- Janela `main` criada no `setup` (`src-tauri/src/lib.rs`); `tauri.conf.json`
  não declara janelas.
- Webview `shell` (`ui/`): HTML/CSS/JS sem bundler, usa `window.__TAURI__`.
  Ela é a fonte de verdade do layout: mede cada `.pane-body` e chama
  `set_layout` com os retângulos em pixels lógicos.
- Webview por conta `acc-<id>`: WhatsApp Web com `data_directory` próprio em
  `<app_data_dir>/accounts/<id>` (sessão isolada). Nasce escondida.
- As webviews das contas ficam **por cima** da interface. Por isso diálogos e o
  arraste das divisórias chamam `setOverlay(true)`, que esconde as contas.
- `src-tauri/inject/whatsapp.js` roda em cada conta: troca a API
  `Notification` por `wa_notify`, lê não lidas do título (`wa_unread`), manda
  links externos para `wa_open_external` e aplica o tema (melhor esforço:
  `localStorage.theme` e a classe `dark` do `body`).
- No Linux o user agent é de Chrome, porque o WhatsApp Web recusa o WebKitGTK.
- Bandeja do sistema (`build_tray` em `lib.rs`, feature `tray-icon`): menu
  Mostrar/Ocultar/Sair; clique esquerdo alterna a janela só no Windows (no
  Linux o AppIndicator só abre o menu). Fechar a janela (`CloseRequested`)
  apenas esconde; sair de vez é pelo menu. `tauri-plugin-single-instance` é o
  primeiro plugin: uma segunda abertura só mostra a janela existente.
- Ícone no Linux: no GNOME/Wayland a barra de tarefas ignora o ícone da janela
  e usa o `.desktop` com o mesmo app_id (`whatsdesk`). Ao iniciar, o módulo
  `linux_integration` grava `~/.local/share/icons/hicolor/256x256/apps/whatsdesk.png`
  e `~/.local/share/applications/whatsdesk.desktop` (com `NoDisplay=true` em
  dev) e usa o caminho do ícone nas notificações.

## Segurança

- `build.rs` lista todos os comandos em `AppManifest::commands`: comando novo
  só funciona se for adicionado lá **e** numa capability.
- `capabilities/shell.json`: só a webview `shell`.
- `capabilities/whatsapp.json`: origem remota `https://web.whatsapp.com`,
  webviews `acc-*`, apenas `wa_notify`, `wa_unread` e `wa_open_external`.
  Nunca dê a ela comandos de gerenciamento de contas ou arquivos.
- Comandos chamados pelo WhatsApp derivam a conta do rótulo da webview, nunca
  de argumento da página. Ids de conta são validados (`[a-z0-9-]`, até 32).
- `wa_open_external` só aceita `http`/`https`.

## Comandos

- `npm install` — instala o CLI do Tauri.
- `npm run icon` — gera `src-tauri/icons/` a partir de `app-icon.svg`.
- `npm run dev` — roda em desenvolvimento.
- `npm run build` — gera os pacotes da plataforma atual (Linux: deb, rpm,
  AppImage; Windows: NSIS e MSI).
- `npm run build:appimage` — só o AppImage, com os plugins "bad" do GStreamer
  (necessários para o H.264 dos vídeos).
- `cd src-tauri && cargo check` / `cargo clippy` — validação do Rust.

O build para Windows deve ser feito no próprio Windows ou pelo GitHub Actions
(cross-compile a partir do Linux não é suportado de forma confiável).

## Releases

Repositório: `moveup-tech/whatsdesk` (público). Branches `main` e `staging`.

1. Atualizar a versão em `package.json`, `src-tauri/Cargo.toml` e
   `src-tauri/tauri.conf.json` (as três iguais).
2. Registrar a seção `## [X.Y.Z] - AAAA-MM-DD` no `CHANGELOG.md`.
3. Enviar a tag `vX.Y.Z`. O workflow `.github/workflows/release.yml` confere a
   versão, cria o release com as notas do CHANGELOG e anexa os instaladores
   de Linux (AppImage, deb, rpm) e Windows (exe, msi).

## Pré-requisitos no Linux (Ubuntu/Debian)

```
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
sudo apt install patchelf gstreamer1.0-libav gstreamer1.0-plugins-bad
rustup default stable
```

`patchelf` é exigido para empacotar o GStreamer no AppImage; `gstreamer1.0-libav`
(decodificador H.264) e `plugins-bad` (`h264parse`) entram no AppImage e
precisam estar instalados na máquina que gera o build.

No Windows: Rust (MSVC), Microsoft C++ Build Tools e WebView2 (já vem no
Windows 10/11).

## Mídia no Linux (WebKitGTK + GStreamer)

- `prefer_software_video_decoding` (em `lib.rs`) zera a prioridade dos
  decodificadores VA-API via `GST_PLUGIN_FEATURE_RANK`: dentro do AppImage o
  decodificador de hardware não mostra o quadro ("Cannot map External OES
  textures"). O de software é o `avdec_h264`.
- O WebKitGTK corrompe vídeos H.264 maiores servidos por URL `blob:` ("NALU
  overflow", "leftover AVC data"), que é como o WhatsApp entrega os vídeos dos
  status. `whatsapp.js` converte esses blobs em `data:` antes de passar ao
  `<video>` (só no Linux); a página continua lendo o endereço `blob:`.
- Diagnóstico: rode o AppImage com `GST_DEBUG=2` e procure por `WARN`/`ERROR`.

## Limitações conhecidas

- O tema do WhatsApp Web segue o do app por melhor esforço; se o WhatsApp
  mudar a forma de guardar o tema, ajuste em `__whatsdeskApplyTheme`.
- Clicar na notificação não foca a conta (o plugin de notificação não expõe o
  clique no desktop).
- Atalhos de teclado do app não funcionam com o foco dentro de uma conta.
