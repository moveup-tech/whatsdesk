fn main() {
    // Listar os comandos explicitamente faz o Tauri gerar as permissões
    // `allow-<comando>` e negar por padrão tudo que não estiver numa capability.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "open_account",
            "remove_account",
            "reload_account",
            "set_layout",
            "set_theme",
            "set_notifications",
            "wa_notify",
            "wa_unread",
            "wa_open_external",
        ]),
    ))
    .expect("falha ao preparar o build do Tauri");
}
