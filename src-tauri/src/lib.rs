//! WhatsDesk: uma janela com a interface (webview `shell`) e uma webview do
//! WhatsApp Web por conta (`acc-<id>`), cada uma com sua própria pasta de dados,
//! para que as sessões fiquem isoladas e continuem conectadas.
//!
//! A interface calcula onde cada conta aparece e chama `set_layout`; o Rust só
//! posiciona, mostra e esconde as webviews.

use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
    sync::Mutex,
};

use serde::Deserialize;
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::WebviewBuilder,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, State, Theme, Url, Webview,
    WebviewUrl,
};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const WHATSAPP_URL: &str = "https://web.whatsapp.com/";
const MAIN_WINDOW: &str = "main";
const SHELL_LABEL: &str = "shell";
const ACCOUNT_PREFIX: &str = "acc-";
const REMOVE_MARKER: &str = ".remove";
const INJECT_SCRIPT: &str = include_str!("../inject/whatsapp.js");

/// O WebKitGTK se identifica de um jeito que o WhatsApp Web recusa; no Windows
/// o WebView2 já é Chromium e usa o próprio user agent.
#[cfg(target_os = "linux")]
const LINUX_USER_AGENT: &str = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

struct Settings {
    names: HashMap<String, String>,
    theme: String,
    notifications: bool,
    /// Caminho absoluto do ícone usado nas notificações (Linux).
    notification_icon: Option<String>,
}

/// No GNOME/Wayland a barra de tarefas ignora o ícone da janela e usa o do
/// arquivo `.desktop` cujo nome bate com o app_id da janela (o nome do binário,
/// `whatsdesk`). Os pacotes .deb/.rpm instalam esse arquivo; rodando em dev ou
/// como AppImage ele não existe. Aqui o app grava, na pasta do usuário, o ícone
/// e um `.desktop` apontando para o executável atual, e devolve o caminho do ícone
/// para usar nas notificações.
#[cfg(target_os = "linux")]
mod linux_integration {
    use std::{fs, path::PathBuf};

    const APP_ID: &str = "whatsdesk";
    const ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");

    fn data_home() -> Option<PathBuf> {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
    }

    fn write_if_changed(path: &PathBuf, content: &[u8]) -> Option<()> {
        if fs::read(path).ok().as_deref() == Some(content) {
            return Some(());
        }
        fs::create_dir_all(path.parent()?).ok()?;
        fs::write(path, content).ok()
    }

    /// Procura outro `.desktop` (além do nosso) que abra o WhatsDesk.
    fn has_other_launcher(data_home: &std::path::Path) -> bool {
        let own = format!("{APP_ID}.desktop");
        let dirs = [
            data_home.join("applications"),
            PathBuf::from("/usr/share/applications"),
            PathBuf::from("/usr/local/share/applications"),
        ];
        dirs.iter()
            .filter_map(|dir| fs::read_dir(dir).ok())
            .flat_map(|entries| entries.flatten())
            .filter(|entry| {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                name.ends_with(".desktop") && name != own.as_str()
            })
            .filter_map(|entry| fs::read_to_string(entry.path()).ok())
            .any(|content| {
                content.lines().any(|line| {
                    line == format!("StartupWMClass={APP_ID}")
                        || line == format!("Exec={APP_ID}")
                        || line.starts_with(&format!("Exec={APP_ID} "))
                })
            })
    }

    pub fn install() -> Option<PathBuf> {
        let data = data_home()?;
        let icon_path = data
            .join("icons/hicolor/256x256/apps")
            .join(format!("{APP_ID}.png"));
        write_if_changed(&icon_path, ICON)?;

        // No AppImage o executável real fica num ponto de montagem temporário.
        let exec = std::env::var_os("APPIMAGE")
            .map(PathBuf::from)
            .or_else(|| std::env::current_exe().ok())?;
        // Fica fora do menu de aplicativos (só serve para o ícone) em dev e quando
        // outro atalho já abre o app: pacote .deb/.rpm ou integração do AppImageLauncher.
        let hidden = if cfg!(debug_assertions) || has_other_launcher(&data) {
            "NoDisplay=true\n"
        } else {
            ""
        };
        let desktop = format!(
            "[Desktop Entry]\nType=Application\nName=WhatsDesk\n\
             Comment=Várias contas do WhatsApp em abas ou lado a lado\n\
             Exec=\"{}\"\nIcon={}\nTerminal=false\n\
             Categories=Network;InstantMessaging;\nStartupWMClass={APP_ID}\n{hidden}",
            exec.display(),
            icon_path.display(),
        );
        let desktop_path = data
            .join("applications")
            .join(format!("{APP_ID}.desktop"));
        write_if_changed(&desktop_path, desktop.as_bytes())?;

        Some(icon_path)
    }
}

struct AppState(Mutex<Settings>);

/// Último layout pedido pela interface. O lock também serializa a criação das
/// webviews com o posicionamento delas.
struct LayoutState(Mutex<Vec<PaneRect>>);

#[derive(Deserialize)]
struct PaneRect {
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

/// O id vira nome de pasta e rótulo de webview: só letras minúsculas, dígitos e hífen.
fn validate_id(id: &str) -> Result<(), String> {
    let ok = !id.is_empty()
        && id.len() <= 32
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if ok {
        Ok(())
    } else {
        Err("identificador de conta inválido".into())
    }
}

fn account_label(id: &str) -> String {
    format!("{ACCOUNT_PREFIX}{id}")
}

fn account_from_label(label: &str) -> Option<&str> {
    label.strip_prefix(ACCOUNT_PREFIX)
}

fn accounts_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("accounts"))
        .map_err(err)
}

fn is_whatsapp_host(host: &str) -> bool {
    ["whatsapp.com", "whatsapp.net"]
        .iter()
        .any(|base| host == *base || host.ends_with(&format!(".{base}")))
}

/// A webview de uma conta só navega dentro do WhatsApp; links externos são
/// abertos no navegador padrão pelo script injetado.
fn allowed_navigation(url: &Url) -> bool {
    match url.scheme() {
        "https" => url.host_str().is_some_and(is_whatsapp_host),
        "blob" | "data" | "about" => true,
        _ => false,
    }
}

/// Apaga as pastas de contas removidas cuja exclusão falhou na hora (arquivo em uso).
fn cleanup_removed_accounts(app: &AppHandle) {
    let Ok(root) = accounts_root(app) else { return };
    let Ok(entries) = fs::read_dir(&root) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.join(REMOVE_MARKER).exists() {
            let _ = fs::remove_dir_all(&path);
        }
    }
}

fn account_webviews(app: &AppHandle) -> Vec<(String, Webview)> {
    app.webviews()
        .into_iter()
        .filter(|(label, _)| label.starts_with(ACCOUNT_PREFIX))
        .collect()
}

#[tauri::command]
async fn open_account(
    app: AppHandle,
    state: State<'_, AppState>,
    layout_state: State<'_, LayoutState>,
    id: String,
    name: String,
) -> Result<(), String> {
    validate_id(&id)?;
    let theme = {
        let mut settings = state.0.lock().map_err(err)?;
        settings.names.insert(id.clone(), clip(name.trim(), 60));
        settings.theme.clone()
    };

    let label = account_label(&id);
    if app.get_webview(&label).is_some() {
        return Ok(());
    }

    let window = app
        .get_window(MAIN_WINDOW)
        .ok_or_else(|| "janela principal não encontrada".to_string())?;
    let data_dir = accounts_root(&app)?.join(&id);
    fs::create_dir_all(&data_dir).map_err(err)?;

    let script = format!(
        "window.__WHATSDESK__ = {};\n{INJECT_SCRIPT}",
        serde_json::json!({ "theme": theme })
    );
    let url: Url = WHATSAPP_URL.parse().map_err(err)?;

    #[allow(unused_mut)]
    let mut builder = WebviewBuilder::new(&label, WebviewUrl::External(url))
        .data_directory(data_dir)
        .initialization_script(&script)
        .on_navigation(allowed_navigation);
    #[cfg(target_os = "linux")]
    {
        builder = builder.user_agent(LINUX_USER_AGENT);
    }

    // Serializa com `set_layout`: sem isso, um layout aplicado durante a criação
    // era desfeito pelo `hide()` logo abaixo e a conta ficava invisível.
    let layout = layout_state.0.lock().map_err(err)?;
    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(0.0, 0.0),
            LogicalSize::new(400.0, 400.0),
        )
        .map_err(err)?;
    #[cfg(target_os = "linux")]
    watch_web_process(&webview, id.clone());

    // Já nasce onde a interface pediu por último (ou escondida, se não aparece).
    match layout.iter().find(|pane| pane.id == id) {
        Some(pane) => place(&webview, pane)?,
        None => webview.hide().map_err(err)?,
    }
    Ok(())
}

fn place(webview: &Webview, pane: &PaneRect) -> Result<(), String> {
    webview
        .set_bounds(Rect {
            position: LogicalPosition::new(pane.x.max(0.0), pane.y.max(0.0)).into(),
            size: LogicalSize::new(pane.width.max(1.0), pane.height.max(1.0)).into(),
        })
        .map_err(err)?;
    webview.show().map_err(err)
}

/// Se o processo do WebKit de uma conta morre (falta de memória, falha do
/// WebKit), a webview fica vazia e a conta some da tela. Recarrega sozinho,
/// no máximo uma vez a cada 10 s para não entrar em laço.
#[cfg(target_os = "linux")]
fn watch_web_process(webview: &Webview, id: String) {
    let _ = webview.with_webview(move |platform| {
        use webkit2gtk::WebViewExt;
        let last_reload = std::cell::Cell::new(None::<std::time::Instant>);
        platform
            .inner()
            .connect_web_process_terminated(move |view, reason| {
                let now = std::time::Instant::now();
                let recent = last_reload
                    .get()
                    .is_some_and(|t| now.duration_since(t) < std::time::Duration::from_secs(10));
                eprintln!(
                    "[whatsdesk] processo do WebKit da conta {id} encerrou ({reason:?}){}",
                    if recent { "; use Recarregar" } else { "; recarregando" }
                );
                if !recent {
                    last_reload.set(Some(now));
                    view.reload();
                }
            });
    });
}

#[tauri::command]
async fn remove_account(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    validate_id(&id)?;
    state.0.lock().map_err(err)?.names.remove(&id);

    if let Some(webview) = app.get_webview(&account_label(&id)) {
        webview.close().map_err(err)?;
    }

    let dir = accounts_root(&app)?.join(&id);
    if dir.exists() && fs::remove_dir_all(&dir).is_err() {
        // O processo da webview ainda pode estar segurando arquivos: apaga no próximo início.
        let _ = fs::write(dir.join(REMOVE_MARKER), b"");
    }
    Ok(())
}

#[tauri::command]
async fn reload_account(app: AppHandle, id: String) -> Result<(), String> {
    validate_id(&id)?;
    if let Some(webview) = app.get_webview(&account_label(&id)) {
        // Recarga nativa: funciona mesmo se o processo da página morreu
        // (um `eval` não teria onde rodar).
        webview.reload().map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
async fn set_layout(
    app: AppHandle,
    layout_state: State<'_, LayoutState>,
    panes: Vec<PaneRect>,
) -> Result<(), String> {
    for pane in &panes {
        validate_id(&pane.id)?;
    }
    let mut layout = layout_state.0.lock().map_err(err)?;
    let visible: HashSet<String> = panes.iter().map(|p| account_label(&p.id)).collect();

    for (label, webview) in account_webviews(&app) {
        if !visible.contains(&label) {
            webview.hide().map_err(err)?;
        }
    }

    for pane in &panes {
        if let Some(webview) = app.get_webview(&account_label(&pane.id)) {
            place(&webview, pane)?;
        }
    }
    *layout = panes;
    Ok(())
}

#[tauri::command]
async fn set_theme(app: AppHandle, state: State<'_, AppState>, theme: String) -> Result<(), String> {
    let native = match theme.as_str() {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        "system" => None,
        _ => return Err("tema inválido".into()),
    };
    state.0.lock().map_err(err)?.theme = theme.clone();

    if let Some(window) = app.get_window(MAIN_WINDOW) {
        let _ = window.set_theme(native);
    }

    let js = format!(
        "window.__whatsdeskApplyTheme && window.__whatsdeskApplyTheme({});",
        serde_json::to_string(&theme).map_err(err)?
    );
    for (_, webview) in account_webviews(&app) {
        let _ = webview.eval(&js);
    }
    Ok(())
}

#[tauri::command]
async fn set_notifications(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    state.0.lock().map_err(err)?.notifications = enabled;
    Ok(())
}

/// Chamado pelo script injetado no WhatsApp Web quando a página cria uma notificação.
/// A conta é deduzida do rótulo da webview, nunca de um argumento da página.
#[tauri::command]
fn wa_notify(
    app: AppHandle,
    webview: Webview,
    state: State<'_, AppState>,
    title: String,
    body: String,
) -> Result<(), String> {
    let id = account_from_label(webview.label())
        .ok_or_else(|| "origem inválida".to_string())?
        .to_string();
    let (enabled, name, icon) = {
        let settings = state.0.lock().map_err(err)?;
        (
            settings.notifications,
            settings.names.get(&id).cloned().unwrap_or_default(),
            settings.notification_icon.clone(),
        )
    };
    if !enabled {
        return Ok(());
    }

    let title = clip(title.trim(), 80);
    let heading = if name.is_empty() {
        title
    } else {
        format!("{} · {}", clip(&name, 40), title)
    };
    let mut notification = app
        .notification()
        .builder()
        .title(heading)
        .body(clip(body.trim(), 240));
    if let Some(icon) = icon {
        notification = notification.icon(icon);
    }
    notification.show().map_err(err)?;
    let _ = app.emit("wa-notification", serde_json::json!({ "id": id }));
    Ok(())
}

#[tauri::command]
fn wa_unread(app: AppHandle, webview: Webview, count: u32) -> Result<(), String> {
    let id = account_from_label(webview.label()).ok_or_else(|| "origem inválida".to_string())?;
    app.emit("wa-unread", serde_json::json!({ "id": id, "count": count.min(9999) }))
        .map_err(err)
}

#[tauri::command]
fn wa_open_external(app: AppHandle, webview: Webview, url: String) -> Result<(), String> {
    account_from_label(webview.label()).ok_or_else(|| "origem inválida".to_string())?;
    let url: Url = url.parse().map_err(err)?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("só links http(s) podem ser abertos".into());
    }
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(err)
}

/// Mostra, restaura e foca a janela principal (bandeja, segunda abertura do app).
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_window(MAIN_WINDOW) {
        if window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false) {
            let _ = window.hide();
        } else {
            show_main_window(app);
        }
    }
}

/// Ícone na bandeja do sistema. No Windows o clique esquerdo mostra/esconde a
/// janela e o direito abre o menu; no Linux só existe o menu (limitação do
/// AppIndicator), por isso ele tem "Mostrar" e "Ocultar".
fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItemBuilder::with_id("show", "Mostrar WhatsDesk").build(app)?;
    let hide = MenuItemBuilder::with_id("hide", "Ocultar").build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Sair").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&show, &hide])
        .separator()
        .item(&quit)
        .build()?;

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("WhatsDesk")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main_window(app),
            "hide" => {
                if let Some(window) = app.get_window(MAIN_WINDOW) {
                    let _ = window.hide();
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// No Linux o WebKit escolhe sozinho o decodificador de vídeo do GStreamer e
/// prefere o de hardware (VA-API). Dentro do AppImage as bibliotecas de GL/VA
/// empacotadas não combinam com o driver do sistema: o quadro é decodificado
/// mas não chega à tela ("Cannot map External OES textures") e os vídeos dos
/// status não tocam. Tirar a prioridade dos decodificadores VA faz o GStreamer
/// usar o de software (avdec_h264, do gst-libav). Precisa rodar antes de o
/// WebKit criar os processos das páginas, que herdam o ambiente. Quem definir
/// GST_PLUGIN_FEATURE_RANK por conta própria mantém a própria escolha.
#[cfg(target_os = "linux")]
fn prefer_software_video_decoding() {
    const RANKS: &str = "vah264dec:NONE,vah265dec:NONE,vavp8dec:NONE,vavp9dec:NONE,\
        vaav1dec:NONE,vampeg2dec:NONE,vajpegdec:NONE,vaapidecodebin:NONE,\
        vaapih264dec:NONE,vaapih265dec:NONE,vaapivp8dec:NONE,vaapivp9dec:NONE,\
        vaapiav1dec:NONE";
    if std::env::var_os("GST_PLUGIN_FEATURE_RANK").is_none() {
        std::env::set_var("GST_PLUGIN_FEATURE_RANK", RANKS);
    }
}

pub fn run() {
    #[cfg(target_os = "linux")]
    prefer_software_video_decoding();

    tauri::Builder::default()
        // Precisa ser o primeiro plugin: abrir o app de novo só traz a janela de volta.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(LayoutState(Mutex::new(Vec::new())))
        .manage(AppState(Mutex::new(Settings {
            names: HashMap::new(),
            theme: "system".into(),
            notifications: true,
            notification_icon: None,
        })))
        .setup(|app| {
            cleanup_removed_accounts(app.handle());

            // Precisa existir antes da janela, para o GNOME associar o ícone a ela.
            #[cfg(target_os = "linux")]
            if let Some(icon) = linux_integration::install() {
                if let Ok(mut settings) = app.state::<AppState>().0.lock() {
                    settings.notification_icon = Some(icon.display().to_string());
                }
            }

            let window = tauri::Window::builder(app, MAIN_WINDOW)
                .title("WhatsDesk")
                .inner_size(1280.0, 820.0)
                .min_inner_size(760.0, 520.0)
                .build()?;
            let size = window
                .inner_size()?
                .to_logical::<f64>(window.scale_factor()?);

            // A interface ocupa a janela toda; as contas ficam por cima, nos painéis.
            window.add_child(
                WebviewBuilder::new(SHELL_LABEL, WebviewUrl::App("index.html".into()))
                    .auto_resize(),
                LogicalPosition::new(0.0, 0.0),
                size,
            )?;

            build_tray(app)?;
            Ok(())
        })
        // Fechar a janela só esconde: o app continua na bandeja, conectado e
        // recebendo notificações. Para sair de vez, use "Sair" no menu da bandeja.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN_WINDOW {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_account,
            remove_account,
            reload_account,
            set_layout,
            set_theme,
            set_notifications,
            wa_notify,
            wa_unread,
            wa_open_external,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o WhatsDesk");
}
