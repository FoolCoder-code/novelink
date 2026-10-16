mod db;
#[cfg(target_os = "linux")]
mod linux_env;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[cfg(target_os = "linux")]
  let webkit_workaround = linux_env::apply();

  tauri::Builder::default()
    .setup(move |app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      #[cfg(target_os = "linux")]
      log::debug!("WebKit workaround: {:?}", webkit_workaround);
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
