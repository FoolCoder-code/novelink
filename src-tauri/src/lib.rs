mod commands;
mod db;
mod ipc_error;
#[cfg(target_os = "linux")]
mod linux_env;
mod logging;
mod session;

use session::Sessions;
use tauri::{Emitter, Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    let webkit_workaround = linux_env::apply();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(logging::plugin())
        .manage(Sessions::default())
        .invoke_handler(tauri::generate_handler![
            commands::background::background_set,
            commands::background::background_get,
            commands::background::background_clear,
            commands::session::session_create_group,
            commands::session::session_create_project,
            commands::session::session_open_group,
            commands::session::session_open_project,
            commands::session::session_info,
            commands::session::session_close,
            commands::registry::registry_projects,
            commands::registry::registry_groups,
            commands::registry::registry_archive,
            commands::registry::registry_forget_project,
            commands::registry::registry_forget_group,
            commands::registry::registry_delete_group,
            commands::registry::settings_list,
            commands::registry::setting_get,
            commands::registry::setting_set,
            commands::registry::setting_delete,
            commands::registry::registry_check_folder,
            commands::registry::registry_scan_folder,
            commands::save::entry_save,
            commands::save::slots_save,
            commands::summary::entries_summary,
            commands::summary::type_counts,
            commands::summary::entry_names,
            commands::summary::relation_count,
            commands::summary::overview_attention,
            commands::types_entries::entry_handle_set,
            commands::types_entries::entry_name_set,
            commands::types_entries::entry_handle_sync_set,
            commands::types_entries::entry_name_override_set,
            commands::types_entries::entry_name_override_clear,
            commands::types_entries::entry_aliases,
            commands::types_entries::entry_values,
            commands::types_entries::entry_value_set,
            commands::types_entries::entry_value_clear,
            commands::types_entries::entry_overrides,
            commands::types_entries::entries_list,
            commands::types_entries::entry_get,
            commands::types_entries::entry_create,
            commands::types_entries::entry_delete,
            commands::entry_move::entry_move_preview,
            commands::entry_move::entry_move_to_group,
            commands::entry_move::entry_move_to_project,
            commands::types_entries::types_list,
            commands::types_entries::type_health,
            commands::types_entries::type_create,
            commands::types_entries::type_update,
            commands::types_entries::type_delete,
            commands::types_entries::types_reorder,
            commands::types_entries::types_seed_builtin,
            commands::types_entries::slots_list,
            commands::types_entries::slot_create,
            commands::types_entries::slot_update,
            commands::types_entries::slot_delete,
            commands::types_entries::slots_reorder,
            commands::types_entries::project_slot_create,
            commands::types_entries::project_slot_update,
            commands::types_entries::project_slot_delete,
            commands::types_entries::project_slots_reorder,
            commands::types_entries::project_slot_override_set,
            commands::types_entries::project_slot_override_clear,
            commands::relations_events::relations_for_entry,
            commands::relations_events::relation_create,
            commands::relations_events::relation_update_kind,
            commands::relations_events::relation_set_bidirectional,
            commands::relations_events::relation_set_aliases_enabled,
            commands::relations_events::relation_delete,
            commands::relations_events::relation_alias_add,
            commands::relations_events::relation_alias_rename,
            commands::relations_events::relation_alias_delete,
            commands::relations_events::relation_aliases_list,
            commands::relations_events::relation_kinds_list,
            commands::relations_events::relation_ends_for_entry,
            commands::relations_events::alias_options,
            commands::relations_events::entry_derived_aliases,
            commands::relations_events::shared_aliases_list,
            commands::relations_events::shared_alias_set,
            commands::relations_events::entry_relations_inherit,
            commands::relations_events::entry_relations_restore,
            commands::relations_events::entry_relations_inherited,
            commands::relations_events::entry_relations_restore_preview,
            commands::relations_events::event_create,
            commands::relations_events::event_update,
            commands::relations_events::event_delete,
            commands::relations_events::event_overrides_apply,
            commands::relations_events::events_list,
            commands::relations_events::events_unscheduled,
            commands::relations_events::event_get,
            commands::relations_events::event_link_list,
            commands::relations_events::event_link_create,
            commands::relations_events::event_link_delete,
            commands::relations_events::lanes_list,
            commands::relations_events::lane_create,
            commands::relations_events::lane_update,
            commands::relations_events::lane_delete,
            commands::relations_events::lanes_reorder,
            commands::manuscript::manuscript_set_body,
            commands::manuscript::manuscript_word_count,
            commands::manuscript::manuscript_book_word_count,
            commands::manuscript::manuscript_word_counts,
            commands::manuscript::manuscript_last_edits,
            commands::manuscript::manuscript_tree,
            commands::manuscript::manuscript_children,
            commands::manuscript::manuscript_node_create,
            commands::manuscript::manuscript_node_rename,
            commands::manuscript::manuscript_node_delete,
            commands::manuscript::manuscript_node_move,
            commands::manuscript::mentions_replace,
            commands::manuscript::scene_appearances,
            commands::manuscript::scenes_mentioning,
            commands::manuscript::entry_first_appearance,
            commands::manuscript::entries_first_appearance,
            commands::snapshots::snapshot_list,
            commands::snapshots::snapshot_get,
            commands::snapshots::snapshot_create,
            commands::snapshots::snapshot_delete,
            commands::snapshots::snapshot_restore,
            commands::mention::mention_resolve,
            commands::calendar::calendar_rulesets_list,
            commands::calendar::calendar_ruleset_create,
            commands::calendar::calendar_ruleset_update,
            commands::calendar::calendar_ruleset_delete,
            commands::calendar::calendar_rulesets_reorder,
            commands::calendar::calendar_validate,
            commands::graph::graph_data,
            commands::graph::graph_positions_get,
            commands::graph::graph_positions_set,
            commands::graph::graph_positions_clear,
            commands::graph::graph_settings_get,
            commands::graph::graph_settings_set,
            commands::group_settings::group_settings_get,
            commands::group_settings::group_settings_set,
            commands::project_meta::project_meta_get,
            commands::project_meta::project_meta_set,
            commands::project_general::project_general_get,
            commands::project_general::project_general_set,
            commands::backup::backup_state,
            commands::backup::backup_set,
            commands::backup::backup_restore,
            commands::project_folder::project_open_folder,
            commands::project_folder::project_export_entries,
            commands::project_folder::project_trash,
            commands::project_group::project_leave_group,
            commands::project_group::project_open_elsewhere,
            commands::project_group::project_join_group,
            commands::project_group::project_change_group,
            commands::project_group::project_group_preview,
            commands::editor::editor_spellcheck_set,
            commands::undo::undo_run,
            commands::undo::undo_page_set,
            commands::mention::mention_resolve_many,
            commands::mention::mention_resolve_ids,
            commands::mention::mention_convert_literals,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event {
                window.state::<Sessions>().remove(window.label());
            }
        })
        .setup(move |app| {
            logging::log_start(&app.package_info().version.to_string());
            // New versions come from the GitHub releases; the page asks before it installs one.
            #[cfg(desktop)]
            app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            #[cfg(target_os = "linux")]
            log::debug!("WebKit workaround: {:?}", webkit_workaround);
            // Automatic backups: once a minute, each open file whose interval has passed and that changed.
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(60));
                for (label, reason) in commands::backup::backup_due_impl(&handle.state::<Sessions>(), crate::db::now_ms()) {
                    let _ = handle.emit_to(label.as_str(), "backup-failed", reason);
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
