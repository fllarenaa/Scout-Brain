//! Scout Brain desktop shell.
//!
//! Wraps the shared web app (apps/web) in a native window and adds what a browser tab can't:
//! a system-tray presence, a global quick-capture shortcut, native notifications, native file
//! drag & drop, window-state memory, and a local on-disk store for offline data.

use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, WindowEvent};
#[cfg(target_os = "macos")]
use tauri::RunEvent;

/// Paths the user actually dropped onto the window. `read_dropped_file` only serves these,
/// so web content can never use it to read arbitrary files.
#[derive(Default)]
struct DroppedFiles(Mutex<HashSet<PathBuf>>);

const MAX_DROP_BYTES: u64 = 50 * 1024 * 1024;

#[tauri::command]
async fn read_dropped_file(path: String, state: tauri::State<'_, DroppedFiles>) -> Result<Vec<u8>, String> {
    let p = PathBuf::from(&path);
    // The webview may ask before the native drop handler has recorded the paths; wait briefly.
    let mut allowed = false;
    for _ in 0..20 {
        allowed = state.0.lock().map_err(|e| e.to_string())?.contains(&p);
        if allowed {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
    if !allowed {
        return Err("File was not dropped onto Scout Brain".into());
    }
    let meta = fs::metadata(&p).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Folders can't be imported; drop files instead".into());
    }
    if meta.len() > MAX_DROP_BYTES {
        return Err("File is larger than 50 MB".into());
    }
    fs::read(&p).map_err(|e| e.to_string())
}

fn store_path(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.' || c == '_') {
        return Err("invalid store key".into());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(format!("{key}.json")))
}

/// Loads the offline store snapshot (notes, tasks, pending changes) from the app data folder.
#[tauri::command]
fn load_store(app: AppHandle, key: String) -> Result<Option<String>, String> {
    let path = store_path(&app, &key)?;
    match fs::read_to_string(&path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Saves the offline store atomically (write to temp file, then rename) so a crash never corrupts it.
#[tauri::command]
fn save_store(app: AppHandle, key: String, json: String) -> Result<(), String> {
    let path = store_path(&app, &key)?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_store(app: AppHandle, key: String) -> Result<(), String> {
    let path = store_path(&app, &key)?;
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn quick_capture(app: &AppHandle, mode: &str) {
    show_main(app);
    let _ = app.emit("quick-capture", mode.to_string());
}

fn open_route(app: &AppHandle, route: &str) {
    show_main(app);
    let _ = app.emit("open-route", route.to_string());
}

/// Ctrl+Shift+Space (⌘+Shift+Space on macOS) opens quick capture from anywhere.
#[cfg(desktop)]
fn quick_capture_shortcut() -> tauri_plugin_global_shortcut::Shortcut {
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};
    #[cfg(target_os = "macos")]
    let mods = Modifiers::SUPER | Modifiers::SHIFT;
    #[cfg(not(target_os = "macos"))]
    let mods = Modifiers::CONTROL | Modifiers::SHIFT;
    Shortcut::new(Some(mods), Code::Space)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        // Launching a second copy focuses the running one instead.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)));

        use tauri_plugin_global_shortcut::ShortcutState;
        let capture = quick_capture_shortcut();
        builder = builder.plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if shortcut == &capture && event.state() == ShortcutState::Pressed {
                        quick_capture(app, "note");
                    }
                })
                .build(),
        );
    }

    builder
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(DroppedFiles::default())
        .invoke_handler(tauri::generate_handler![read_dropped_file, load_store, save_store, delete_store])
        .setup(|app| {
            // Note: Tauri keeps only one setup hook, so all startup work lives here.
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                // Another app may already own the shortcut; Scout Brain still works without it.
                if let Err(e) = app.global_shortcut().register(quick_capture_shortcut()) {
                    eprintln!("could not register quick-capture shortcut: {e}");
                }
            }
            let open = MenuItem::with_id(app, "open", "Open Scout Brain", true, None::<&str>)?;
            let capture = MenuItem::with_id(app, "capture", "Quick capture…", true, Some("CmdOrCtrl+Shift+Space"))?;
            let task = MenuItem::with_id(app, "task", "New task…", true, None::<&str>)?;
            let assistant = MenuItem::with_id(app, "assistant", "Ask assistant", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Scout Brain", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(app, &[&open, &sep, &capture, &task, &assistant, &sep2, &quit])?;

            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().cloned().expect("app icon"))
                .tooltip("Scout Brain")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_main(app),
                    "capture" => quick_capture(app, "note"),
                    "task" => quick_capture(app, "task"),
                    "assistant" => open_route(app, "/assistant/"),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        let app = tray.app_handle();
                        match app.get_webview_window("main") {
                            Some(w) if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) => {
                                let _ = w.hide();
                            }
                            _ => show_main(app),
                        }
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Closing the window keeps Scout Brain in the tray so reminders and the shortcut keep working.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
                if let Some(state) = window.app_handle().try_state::<DroppedFiles>() {
                    if let Ok(mut set) = state.0.lock() {
                        set.extend(paths.iter().cloned());
                    }
                }
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("error while building Scout Brain")
        .run(|_app, _event| {
            // macOS: clicking the dock icon re-opens the hidden window.
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = _event {
                show_main(_app);
            }
        });
}
