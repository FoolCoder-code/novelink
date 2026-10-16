mod commands;
mod db;
mod ipc_error;
#[cfg(target_os = "linux")]
mod linux_env;
mod session;

use session::Sessions;
use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[cfg(target_os = "linux")]
  let webkit_workaround = linux_env::apply();

  tauri::Builder::default()
    .manage(Sessions::default())
    .invoke_handler(tauri::generate_handler![
      commands::session::session_create_group,
      commands::session::session_create_project,
      commands::session::session_open_group,
      commands::session::session_open_project,
      commands::session::session_info,
      commands::session::session_close,
      commands::session::entry_types_list,
    ])
    .on_window_event(|window, event| {
      if let WindowEvent::Destroyed = event {
        window.state::<Sessions>().remove(window.label());
      }
    })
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
