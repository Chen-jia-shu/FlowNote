use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn GetAsyncKeyState(v_key: i32) -> i16;
}

/// Returns true while the primary mouse button is physically held down (Windows).
/// Prevents edge-dock collapse from fighting Windows' active drag loop.
fn is_left_mouse_down() -> bool {
    #[cfg(target_os = "windows")]
    unsafe {
        (GetAsyncKeyState(0x01) as u16 & 0x8000) != 0
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DockStatePayload {
    docked_side: Option<String>,
    peeking: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MaximizeChangedPayload {
    label: String,
    maximized: bool,
}

#[derive(Clone, Serialize)]
struct FileChangedPayload {
    date: String,
    content: String,
}

#[derive(Clone, Serialize)]
struct ProjectChangedPayload {
    id: String,
    content: String,
}

#[derive(Clone, Serialize)]
struct CustomFontFile {
    name: String,
    path: String,
}

struct DockRuntime {
    auto_fold: bool,
    docked_side: Option<String>,
    peeking: bool,
    saved_width: u32,
    saved_height: u32,
    saved_x: i32,
    saved_y: i32,
    internal_move_until: Option<Instant>,
    peeking_since: Option<Instant>,
    pending_move_pos: Option<PhysicalPosition<i32>>,
    pending_move_at: Option<Instant>,
}

impl Default for DockRuntime {
    fn default() -> Self {
        Self {
            auto_fold: true,
            docked_side: None,
            peeking: false,
            saved_width: 420,
            saved_height: 620,
            saved_x: 320,
            saved_y: 80,
            internal_move_until: None,
            peeking_since: None,
            pending_move_pos: None,
            pending_move_at: None,
        }
    }
}

struct AppState {
    base_dir: PathBuf,
    recent_self_writes: Arc<Mutex<HashMap<String, Instant>>>,
    dock: Arc<Mutex<DockRuntime>>,
}

fn resolve_flownote_dir() -> PathBuf {
    if let Ok(env_dir) = std::env::var("FLOWNOTE_DIR") {
        if !env_dir.trim().is_empty() {
            return PathBuf::from(env_dir.trim());
        }
    }
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
    home.join("FlowNote")
}

fn ensure_layout(base_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(base_dir.join("daily")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join("projects")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join("assets")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join("fonts")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join(".flownote")).map_err(|e| e.to_string())?;
    Ok(())
}

fn is_valid_date_name(date: &str) -> bool {
    let bytes = date.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes.iter().enumerate().all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
}

fn is_valid_project_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn atomic_write_file(target: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = target.with_extension("md.tmp");
    fs::write(&tmp, content).map_err(|e| e.to_string())?;
    fs::rename(&tmp, target).map_err(|e| e.to_string())?;
    Ok(())
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for b in input.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\r' | b'\n' | b' ' | b'\t' => continue,
            _ => return Err("Invalid base64 image payload".to_string()),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Ok(out)
}

#[tauri::command]
fn save_image_asset(
    state: State<'_, AppState>,
    data_base64: String,
    ext: Option<String>,
) -> Result<String, String> {
    ensure_layout(&state.base_dir)?;
    let cleaned_ext: String = ext
        .unwrap_or_else(|| "png".to_string())
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(6)
        .collect();
    let safe_ext = match cleaned_ext.as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" => cleaned_ext,
        _ => "png".to_string(),
    };
    let raw_b64 = match data_base64.find(",") {
        Some(idx) if data_base64.starts_with("data:") => &data_base64[idx + 1..],
        _ => data_base64.as_str(),
    };
    let bytes = decode_base64(raw_b64)?;
    if bytes.is_empty() {
        return Err("Empty image payload".to_string());
    }
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let mut seq: u32 = 0;
    let file_name = loop {
        let candidate = if seq == 0 {
            format!("img_{}.{}", ts, safe_ext)
        } else {
            format!("img_{}_{}.{}", ts, seq, safe_ext)
        };
        if !state.base_dir.join("assets").join(&candidate).exists() {
            break candidate;
        }
        seq += 1;
    };
    let target = state.base_dir.join("assets").join(&file_name);
    fs::write(&target, &bytes).map_err(|e| e.to_string())?;
    Ok(format!("assets/{}", file_name))
}

#[tauri::command]
fn get_flownote_dir(state: State<'_, AppState>) -> String {
    state.base_dir.to_string_lossy().to_string()
}

#[tauri::command]
fn load_all_notes(state: State<'_, AppState>) -> Result<HashMap<String, String>, String> {
    ensure_layout(&state.base_dir)?;
    let daily_dir = state.base_dir.join("daily");
    let mut map = HashMap::new();
    let entries = fs::read_dir(&daily_dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("md") {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                if is_valid_date_name(stem) {
                    if let Ok(content) = fs::read_to_string(&path) {
                        if !content.trim().is_empty() {
                            map.insert(stem.to_string(), content);
                        }
                    }
                }
            }
        }
    }
    Ok(map)
}

fn now_epoch_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn append_jsonl_entry(
    base_dir: &Path,
    log_name: &str,
    entry: &serde_json::Value,
) -> Result<(), String> {
    ensure_layout(base_dir)?;
    let path = base_dir.join(".flownote").join(log_name);
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    let line = serde_json::to_string(entry).map_err(|e| e.to_string())?;
    writeln!(file, "{}", line).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn append_meta_log(
    state: State<'_, AppState>,
    log_name: String,
    entry_json: String,
) -> Result<(), String> {
    if log_name != "migrations.jsonl" && log_name != "deletions.jsonl" {
        return Err("Unsupported meta log name".to_string());
    }
    let parsed: serde_json::Value =
        serde_json::from_str(&entry_json).map_err(|e| e.to_string())?;
    append_jsonl_entry(&state.base_dir, &log_name, &parsed)
}

#[tauri::command]
fn save_day_note(state: State<'_, AppState>, date: String, content: String) -> Result<(), String> {
    if !is_valid_date_name(&date) {
        return Err(format!("Invalid date: {}", date));
    }
    ensure_layout(&state.base_dir)?;
    let target = state.base_dir.join("daily").join(format!("{}.md", date));

    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert(format!("daily:{}", date), Instant::now());
    }

    if content.trim().is_empty() {
        if target.exists() {
            let _ = append_jsonl_entry(
                &state.base_dir,
                "deletions.jsonl",
                &serde_json::json!({
                    "epochMs": now_epoch_ms(),
                    "kind": "daily",
                    "id": date,
                    "reason": "emptied"
                }),
            );
            let _ = fs::remove_file(&target);
        }
        return Ok(());
    }

    let normalized = format!("{}\n", content.trim_end());
    atomic_write_file(&target, &normalized)
}

#[tauri::command]
fn load_all_projects(state: State<'_, AppState>) -> Result<HashMap<String, String>, String> {
    ensure_layout(&state.base_dir)?;
    let proj_dir = state.base_dir.join("projects");
    let mut map = HashMap::new();
    let entries = fs::read_dir(&proj_dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("md") {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                if is_valid_project_id(stem) {
                    if let Ok(content) = fs::read_to_string(&path) {
                        if !content.trim().is_empty() {
                            map.insert(stem.to_string(), content);
                        }
                    }
                }
            }
        }
    }
    Ok(map)
}

#[tauri::command]
fn save_project_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    content: String,
) -> Result<(), String> {
    if !is_valid_project_id(&id) {
        return Err(format!("Invalid project id: {}", id));
    }
    ensure_layout(&state.base_dir)?;
    let target = state.base_dir.join("projects").join(format!("{}.md", id));

    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert(format!("proj:{}", id), Instant::now());
    }

    let normalized = format!("{}\n", content.trim_end());
    atomic_write_file(&target, &normalized)?;
    let _ = app.emit(
        "flownote://project-changed",
        ProjectChangedPayload {
            id,
            content: normalized,
        },
    );
    Ok(())
}

#[tauri::command]
fn delete_project_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    title: Option<String>,
    deleted_at: Option<String>,
) -> Result<(), String> {
    if !is_valid_project_id(&id) {
        return Err(format!("Invalid project id: {}", id));
    }
    let target = state.base_dir.join("projects").join(format!("{}.md", id));
    if target.exists() {
        let mut resolved_title = title.unwrap_or_default();
        if resolved_title.trim().is_empty() {
            if let Ok(raw) = fs::read_to_string(&target) {
                for line in raw.lines() {
                    let t = line.trim();
                    if let Some(rest) = t.strip_prefix("# ") {
                        resolved_title = rest.trim().to_string();
                        break;
                    }
                }
            }
        }
        let _ = append_jsonl_entry(
            &state.base_dir,
            "deletions.jsonl",
            &serde_json::json!({
                "ts": deleted_at.unwrap_or_default(),
                "epochMs": now_epoch_ms(),
                "kind": "project",
                "id": id,
                "title": resolved_title,
                "reason": "deleted_by_user"
            }),
        );
        let _ = fs::remove_file(&target);
    }
    let label = format!("proj-{}", id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.hide();
    }
    let _ = app.emit("flownote://project-deleted", id);
    Ok(())
}

#[tauri::command]
fn load_settings(state: State<'_, AppState>) -> Result<Option<String>, String> {
    ensure_layout(&state.base_dir)?;
    let path = state.base_dir.join(".flownote").join("settings.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_settings(state: State<'_, AppState>, content: String) -> Result<(), String> {
    ensure_layout(&state.base_dir)?;
    let path = state.base_dir.join(".flownote").join("settings.json");
    atomic_write_file(&path, &content)
}

#[tauri::command]
fn load_footprints(state: State<'_, AppState>) -> Result<Option<String>, String> {
    ensure_layout(&state.base_dir)?;
    let path = state.base_dir.join(".flownote").join("footprints.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_footprints(
    app: AppHandle,
    state: State<'_, AppState>,
    content: String,
) -> Result<(), String> {
    ensure_layout(&state.base_dir)?;
    let path = state.base_dir.join(".flownote").join("footprints.json");
    atomic_write_file(&path, &content)?;
    let _ = app.emit("flownote://footprints-changed", content);
    Ok(())
}

#[tauri::command]
fn list_custom_fonts(state: State<'_, AppState>) -> Result<Vec<CustomFontFile>, String> {
    ensure_layout(&state.base_dir)?;
    let fonts_dir = state.base_dir.join("fonts");
    let mut list = Vec::new();
    for entry in fs::read_dir(fonts_dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if matches!(ext.as_str(), "ttf" | "otf" | "woff2") {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                list.push(CustomFontFile {
                    name: stem.to_string(),
                    path: path.to_string_lossy().to_string(),
                });
            }
        }
    }
    list.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(list)
}

#[tauri::command]
fn open_flownote_dir(state: State<'_, AppState>) -> Result<(), String> {
    ensure_layout(&state.base_dir)?;
    let dir = &state.base_dir;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer").arg(dir).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(dir).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open").arg(dir).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_always_on_top(app: AppHandle, pinned: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.set_always_on_top(pinned).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_edge_auto_fold(state: State<'_, AppState>, enabled: bool) {
    if let Ok(mut dock) = state.dock.lock() {
        dock.auto_fold = enabled;
    }
}

fn emit_dock_state(app: &AppHandle, docked_side: Option<String>, peeking: bool) {
    let _ = app.emit("flownote://dock-state", DockStatePayload { docked_side, peeking });
}

fn apply_dock_collapse(app: &AppHandle, dock_arc: &Arc<Mutex<DockRuntime>>, side: &str) -> Result<(), String> {
    let win = app.get_webview_window("main").ok_or("main window missing")?;
    if win.is_maximized().unwrap_or(false) {
        let _ = win.unmaximize();
    }
    let monitor = win.current_monitor().map_err(|e| e.to_string())?.ok_or("no monitor")?;
    let scale = monitor.scale_factor().max(1.0);
    let area = monitor.work_area();
    let wa_x = area.position.x;
    let wa_y = area.position.y;
    let wa_w = area.size.width as i32;
    let wa_h = area.size.height as i32;

    let cur_size = win.outer_size().map_err(|e| e.to_string())?;
    let cur_pos = win.outer_position().map_err(|e| e.to_string())?;

    let min_normal_w = (200.0 * scale) as u32;
    let min_normal_h = (200.0 * scale) as u32;

    let mut dock = dock_arc.lock().map_err(|_| "lock poisoned")?;
    if dock.docked_side.is_none() || dock.peeking {
        if cur_size.width >= min_normal_w && cur_size.height >= min_normal_h {
            dock.saved_width = cur_size.width;
            dock.saved_height = cur_size.height;
        }
        dock.saved_x = cur_pos.x;
        dock.saved_y = cur_pos.y;
    }
    dock.docked_side = Some(side.to_string());
    dock.peeking = false;
    dock.peeking_since = None;
    dock.pending_move_pos = None;
    dock.pending_move_at = None;
    dock.internal_move_until = Some(Instant::now() + Duration::from_millis(600));

    let (strip_w, strip_h, target_x, target_y) = if side == "top" {
        let sw = (164.0 * scale).round() as u32;
        let sh = (28.0 * scale).round() as u32;
        let center_x = dock.saved_x + (dock.saved_width as i32) / 2 - (sw as i32) / 2;
        let pad_x = (20.0 * scale) as i32;
        let max_x = (wa_x + wa_w - (sw as i32) - pad_x).max(wa_x + pad_x);
        (sw, sh, center_x.clamp(wa_x + pad_x, max_x), wa_y)
    } else {
        let sw = (30.0 * scale).round() as u32;
        let sh = (156.0 * scale).round() as u32;
        let tx = if side == "left" {
            wa_x
        } else {
            wa_x + wa_w - (sw as i32)
        };
        let pad_y = (20.0 * scale) as i32;
        let max_y = (wa_y + wa_h - (sh as i32) - pad_y).max(wa_y + pad_y);
        (sw, sh, tx, dock.saved_y.clamp(wa_y + pad_y, max_y))
    };

    drop(dock);
    emit_dock_state(app, Some(side.to_string()), false);

    win.set_size(PhysicalSize::new(strip_w, strip_h)).map_err(|e| e.to_string())?;
    win.set_position(PhysicalPosition::new(target_x, target_y)).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn dock_window_edge(app: AppHandle, state: State<'_, AppState>, side: String) -> Result<(), String> {
    apply_dock_collapse(&app, &state.dock, &side)
}

#[tauri::command]
fn peek_docked_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let win = app.get_webview_window("main").ok_or("main window missing")?;
    let monitor = win.current_monitor().map_err(|e| e.to_string())?.ok_or("no monitor")?;
    let scale = monitor.scale_factor().max(1.0);
    let area = monitor.work_area();
    let wa_x = area.position.x;
    let wa_y = area.position.y;
    let wa_w = area.size.width as i32;
    let wa_h = area.size.height as i32;

    let mut dock = state.dock.lock().map_err(|_| "lock poisoned")?;
    let Some(side) = dock.docked_side.clone() else {
        return Ok(());
    };
    if dock.peeking {
        return Ok(());
    }

    let w = dock.saved_width.max((360.0 * scale) as u32).min((wa_w as u32).saturating_sub(24));
    let h = dock.saved_height.max((420.0 * scale) as u32).min((wa_h as u32).saturating_sub(24));

    dock.peeking = true;
    dock.peeking_since = Some(Instant::now());
    dock.pending_move_pos = None;
    dock.pending_move_at = None;
    dock.internal_move_until = Some(Instant::now() + Duration::from_millis(650));

    let pad = (4.0 * scale) as i32;
    let (target_x, target_y) = if side == "top" {
        let max_x = (wa_x + wa_w - (w as i32) - pad).max(wa_x + pad);
        (dock.saved_x.clamp(wa_x + pad, max_x), wa_y + pad)
    } else {
        let tx = if side == "left" {
            wa_x + pad
        } else {
            wa_x + wa_w - (w as i32) - pad
        };
        let max_y = (wa_y + wa_h - (h as i32) - pad).max(wa_y + pad);
        (tx, dock.saved_y.clamp(wa_y + pad, max_y))
    };

    drop(dock);
    emit_dock_state(&app, Some(side), true);

    win.set_size(PhysicalSize::new(w, h)).map_err(|e| e.to_string())?;
    win.set_position(PhysicalPosition::new(target_x, target_y)).map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
fn unpeek_docked_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if is_left_mouse_down() {
        return Ok(());
    }
    if let Some(app_win) = app.get_webview_window("appearance") {
        if app_win.is_visible().unwrap_or(false) {
            return Ok(());
        }
    }
    let side = {
        let dock = state.dock.lock().map_err(|_| "lock poisoned")?;
        if !dock.peeking {
            return Ok(());
        }
        if let Some(since) = dock.peeking_since {
            if since.elapsed() < Duration::from_millis(480) {
                return Ok(());
            }
        }
        dock.docked_side.clone()
    };
    if let Some(s) = side {
        apply_dock_collapse(&app, &state.dock, &s)?;
    }
    Ok(())
}

#[tauri::command]
fn undock_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let win = app.get_webview_window("main").ok_or("main window missing")?;
    let monitor = win.current_monitor().map_err(|e| e.to_string())?.ok_or("no monitor")?;
    let scale = monitor.scale_factor().max(1.0);
    let area = monitor.work_area();
    let wa_x = area.position.x;
    let wa_y = area.position.y;
    let wa_w = area.size.width as i32;
    let wa_h = area.size.height as i32;

    let mut dock = state.dock.lock().map_err(|_| "lock poisoned")?;
    let w = dock.saved_width.max((380.0 * scale) as u32).min((wa_w as u32).saturating_sub(40));
    let h = dock.saved_height.max((460.0 * scale) as u32).min((wa_h as u32).saturating_sub(40));
    dock.docked_side = None;
    dock.peeking = false;
    dock.peeking_since = None;
    dock.pending_move_pos = None;
    dock.pending_move_at = None;
    dock.internal_move_until = Some(Instant::now() + Duration::from_millis(650));

    let target_x = wa_x + (wa_w - (w as i32)) / 2;
    let target_y = wa_y + (wa_h - (h as i32)) / 2;
    drop(dock);

    emit_dock_state(&app, None, false);
    win.set_size(PhysicalSize::new(w, h)).map_err(|e| e.to_string())?;
    win.set_position(PhysicalPosition::new(target_x, target_y)).map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    Ok(())
}

fn ensure_appearance_window(
    app: &AppHandle,
    initial_tab: Option<&str>,
) -> Result<(tauri::WebviewWindow, bool), String> {
    if let Some(existing) = app.get_webview_window("appearance") {
        return Ok((existing, false));
    }

    let url = match initial_tab {
        Some(tab) if matches!(tab, "header" | "bg" | "text") => {
            format!("index.html?window=appearance&tab={}", tab)
        }
        _ => "index.html?window=appearance".to_string(),
    };

    let win = WebviewWindowBuilder::new(app, "appearance", WebviewUrl::App(url.into()))
        .title("Timeflow 外观与调色")
        .inner_size(344.0, 576.0)
        .min_inner_size(292.0, 380.0)
        .resizable(true)
        .maximizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .shadow(false)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;

    // Position neatly beside the main sticky window so it never covers the text
    if let Some(main_win) = app.get_webview_window("main") {
        if let (Ok(main_pos), Ok(main_size), Ok(Some(monitor))) = (
            main_win.outer_position(),
            main_win.outer_size(),
            main_win.current_monitor(),
        ) {
            let scale = monitor.scale_factor().max(1.0);
            let area = monitor.work_area();
            let wa_x = area.position.x;
            let wa_y = area.position.y;
            let wa_w = area.size.width as i32;
            let wa_h = area.size.height as i32;
            let app_w = (344.0 * scale) as i32;
            let app_h = (576.0 * scale) as i32;
            let gap = (12.0 * scale) as i32;

            let right_x = main_pos.x + main_size.width as i32 + gap;
            let left_x = main_pos.x - app_w - gap;
            let target_x = if right_x + app_w <= wa_x + wa_w {
                right_x
            } else if left_x >= wa_x {
                left_x
            } else {
                (wa_x + wa_w - app_w - gap).max(wa_x + gap)
            };
            let max_y = (wa_y + wa_h - app_h - gap).max(wa_y + gap);
            let target_y = main_pos.y.clamp(wa_y + gap, max_y);
            let _ = win.set_position(PhysicalPosition::new(target_x, target_y));
        }
    }

    let app_handle = app.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if let Some(w) = app_handle.get_webview_window("appearance") {
                let _ = w.hide();
            }
            let _ = app_handle.emit("flownote://appearance-visibility", false);
        }
        WindowEvent::Resized(_) => {
            if let Some(w) = app_handle.get_webview_window("appearance") {
                if w.is_maximized().unwrap_or(false) {
                    let _ = w.unmaximize();
                }
            }
        }
        _ => {}
    });

    Ok((win, true))
}

/// MUST be async on Windows: creating a WebView2 window inside a sync command deadlocks the UI thread.
#[tauri::command]
async fn open_appearance_window(app: AppHandle, focus_tab: Option<String>) -> Result<(), String> {
    let (win, _created) = ensure_appearance_window(&app, focus_tab.as_deref())?;
    let _ = win.show();
    let _ = win.unminimize();
    let _ = win.set_focus();
    let _ = app.emit("flownote://appearance-visibility", true);
    if let Some(tab) = focus_tab {
        let _ = app.emit("flownote://appearance-focus-tab", tab);
    }
    Ok(())
}

/// MUST be async on Windows to avoid WebView2 window creation deadlock.
#[tauri::command]
async fn toggle_appearance_window(app: AppHandle) -> Result<bool, String> {
    if let Some(existing) = app.get_webview_window("appearance") {
        if existing.is_visible().unwrap_or(false) {
            let _ = existing.hide();
            let _ = app.emit("flownote://appearance-visibility", false);
            return Ok(false);
        }
    }
    open_appearance_window(app, None).await?;
    Ok(true)
}

#[tauri::command]
async fn close_appearance_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("appearance") {
        let _ = win.hide();
    }
    let _ = app.emit("flownote://appearance-visibility", false);
    Ok(())
}

/// MUST be async on Windows to avoid WebView2 window creation deadlock!
#[tauri::command]
async fn open_project_window(app: AppHandle, project_id: String) -> Result<(), String> {
    if !is_valid_project_id(&project_id) {
        return Err(format!("Invalid project id: {}", project_id));
    }
    let label = format!("proj-{}", project_id);
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.show();
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = format!("index.html?window=project&id={}", project_id);
    let win = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .title("Timeflow 长任务便签")
        .inner_size(416.0, 576.0)
        .min_inner_size(300.0, 340.0)
        .resizable(true)
        .maximizable(true)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;

    if let Some(main_win) = app.get_webview_window("main") {
        if let (Ok(main_pos), Ok(main_size), Ok(Some(monitor))) = (
            main_win.outer_position(),
            main_win.outer_size(),
            main_win.current_monitor(),
        ) {
            let scale = monitor.scale_factor().max(1.0);
            let area = monitor.work_area();
            let wa_x = area.position.x;
            let wa_y = area.position.y;
            let wa_w = area.size.width as i32;
            let wa_h = area.size.height as i32;
            let pw = (416.0 * scale) as i32;
            let ph = (576.0 * scale) as i32;
            let gap = (14.0 * scale) as i32;

            let left_x = main_pos.x - pw - gap;
            let right_x = main_pos.x + main_size.width as i32 + gap;
            let target_x = if left_x >= wa_x {
                left_x
            } else if right_x + pw <= wa_x + wa_w {
                right_x
            } else {
                (wa_x + (wa_w - pw) / 2).max(wa_x + gap)
            };
            let max_y = (wa_y + wa_h - ph - gap).max(wa_y + gap);
            let target_y = main_pos.y.clamp(wa_y + gap, max_y);
            let _ = win.set_position(PhysicalPosition::new(target_x, target_y));
        }
    }

    let app_handle = app.clone();
    let win_label = label.clone();
    let pid_copy = project_id.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if let Some(w) = app_handle.get_webview_window(&win_label) {
                let _ = w.hide();
            }
            let _ = app_handle.emit("flownote://project-window-closed", pid_copy.clone());
        }
        WindowEvent::Resized(_) => {
            if let Some(w) = app_handle.get_webview_window(&win_label) {
                let maximized = w.is_maximized().unwrap_or(false);
                let _ = app_handle.emit(
                    "flownote://maximize-changed",
                    MaximizeChangedPayload {
                        label: win_label.clone(),
                        maximized,
                    },
                );
            }
        }
        _ => {}
    });

    let _ = win.show();
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
async fn close_project_window(
    app: AppHandle,
    project_id: String,
    focus_in_main: Option<bool>,
) -> Result<(), String> {
    let label = format!("proj-{}", project_id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.hide();
    }
    if focus_in_main.unwrap_or(false) {
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.show();
            let _ = main_win.set_focus();
        }
        let _ = app.emit("flownote://focus-project-tab", project_id);
    } else {
        let _ = app.emit("flownote://project-window-closed", project_id);
    }
    Ok(())
}

#[tauri::command]
fn toggle_maximize_window(
    app: AppHandle,
    state: State<'_, AppState>,
    window_label: Option<String>,
) -> Result<bool, String> {
    let label = window_label.unwrap_or_else(|| "main".to_string());
    let Some(win) = app.get_webview_window(&label) else {
        return Err(format!("Window not found: {}", label));
    };

    if label == "main" {
        let was_docked = state
            .dock
            .lock()
            .map(|d| d.docked_side.is_some())
            .unwrap_or(false);
        if was_docked {
            if let Ok(mut d) = state.dock.lock() {
                d.docked_side = None;
                d.peeking = false;
                d.peeking_since = None;
                d.pending_move_at = None;
                d.pending_move_pos = None;
                d.internal_move_until = Some(Instant::now() + Duration::from_millis(500));
            }
            emit_dock_state(&app, None, false);
        }
    }

    let currently_max = win.is_maximized().unwrap_or(false);
    let next_max = if currently_max {
        win.unmaximize().map_err(|e| e.to_string())?;
        false
    } else {
        if label == "main" {
            if let Ok(mut d) = state.dock.lock() {
                d.pending_move_at = None;
                d.pending_move_pos = None;
                d.internal_move_until = Some(Instant::now() + Duration::from_millis(500));
            }
        }
        win.maximize().map_err(|e| e.to_string())?;
        true
    };

    let _ = app.emit(
        "flownote://maximize-changed",
        MaximizeChangedPayload {
            label,
            maximized: next_max,
        },
    );
    Ok(next_max)
}

#[tauri::command]
async fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    if let Some(app_win) = app.get_webview_window("appearance") {
        let _ = app_win.hide();
        let _ = app.emit("flownote://appearance-visibility", false);
    }
    if let Some(win) = app.get_webview_window("main") {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn send_windows_notification(title: String, body: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let escape_xml = |s: &str| {
            s.replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
                .replace('"', "&quot;")
                .replace('\'', "&apos;")
        };
        let t = escape_xml(&title);
        let b = escape_xml(&body);
        let ps_script = format!(
            "$ErrorActionPreference='SilentlyContinue'; \
             [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; \
             [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null; \
             $xml = New-Object Windows.Data.Xml.Dom.XmlDocument; \
             $xml.LoadXml('<toast><visual><binding template=\"ToastGeneric\"><text>{t}</text><text>{b}</text></binding></visual></toast>'); \
             $toast = New-Object Windows.UI.Notifications.ToastNotification $xml; \
             $appId = '{{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}}\\WindowsPowerShell\\v1.0\\powershell.exe'; \
             [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast);"
        );
        Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (title, body);
    }
    Ok(())
}

#[derive(Clone, Serialize, serde::Deserialize)]
struct DetectedCoords {
    lat: f64,
    lon: f64,
    label: Option<String>,
}

/// Detects local coordinates natively outside WebView2 CORS/mixed-content limits.
/// Respects Windows system proxy & tries China-friendly IP endpoints plus OS GeoCoordinateWatcher fallback.
#[tauri::command]
async fn detect_local_coordinates() -> Result<Option<DetectedCoords>, String> {
    tauri::async_runtime::spawn_blocking(|| -> Result<Option<DetectedCoords>, String> {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;

            let ps_script = r#"
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Emit-Coord($lat, $lon, $label) {
  $la = 0.0; $lo = 0.0
  $style = [System.Globalization.NumberStyles]::Float
  $inv = [System.Globalization.CultureInfo]::InvariantCulture
  if ([double]::TryParse("$lat", $style, $inv, [ref]$la) -and [double]::TryParse("$lon", $style, $inv, [ref]$lo)) {
    if ($la -ge -90 -and $la -le 90 -and $lo -ge -180 -and $lo -le 180 -and ($la -ne 0 -or $lo -ne 0)) {
      $obj = @{ lat = [Math]::Round($la, 4); lon = [Math]::Round($lo, 4) }
      if ($label -and "$label".Trim().Length -gt 0) { $obj.label = "$label".Trim() }
      $obj | ConvertTo-Json -Compress
      exit 0
    }
  }
}

try {
  $r = Invoke-RestMethod -Uri 'http://ip-api.com/json/?lang=zh-CN' -TimeoutSec 4
  if ($r -and $r.status -eq 'success') { Emit-Coord $r.lat $r.lon $r.city }
} catch {}

try {
  $r = Invoke-RestMethod -Uri 'https://ipwho.is/' -TimeoutSec 4
  if ($r -and $r.success -ne $false) { Emit-Coord $r.latitude $r.longitude $r.city }
} catch {}

try {
  $r = Invoke-RestMethod -Uri 'https://api.ip.sb/geoip' -TimeoutSec 4
  if ($r) { Emit-Coord $r.latitude $r.longitude $r.city }
} catch {}

try {
  $r = Invoke-RestMethod -Uri 'https://ipinfo.io/json' -TimeoutSec 4
  if ($r -and $r.loc) {
    $parts = "$($r.loc)".Split(',')
    if ($parts.Length -eq 2) { Emit-Coord $parts[0] $parts[1] $r.city }
  }
} catch {}

try {
  $r = Invoke-RestMethod -Uri 'https://get.geojs.io/v1/ip/geo.json' -TimeoutSec 4
  if ($r) { Emit-Coord $r.latitude $r.longitude $r.city }
} catch {}

try {
  $r = Invoke-RestMethod -Uri 'https://ipapi.co/json/' -TimeoutSec 4
  if ($r) { Emit-Coord $r.latitude $r.longitude $r.city }
} catch {}

try {
  Add-Type -AssemblyName System.Device
  $w = New-Object System.Device.Location.GeoCoordinateWatcher
  $w.TryStart($false, [TimeSpan]::FromMilliseconds(2200)) | Out-Null
  for ($i = 0; $i -lt 12; $i++) {
    if ($w.Position.Location -and -not $w.Position.Location.IsUnknown) {
      $loc = $w.Position.Location
      $w.Stop()
      Emit-Coord $loc.Latitude $loc.Longitude $null
    }
    Start-Sleep -Milliseconds 180
  }
  $w.Stop()
} catch {}
"#;
            let output = Command::new("powershell")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    ps_script,
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output();

            if let Ok(out) = output {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if let Some(line) = text.lines().rev().find(|l| l.trim_start().starts_with('{')) {
                    if let Ok(coords) = serde_json::from_str::<DetectedCoords>(line.trim()) {
                        if coords.lat.is_finite()
                            && coords.lon.is_finite()
                            && (-90.0..=90.0).contains(&coords.lat)
                            && (-180.0..=180.0).contains(&coords.lon)
                        {
                            return Ok(Some(coords));
                        }
                    }
                }
            }
            Ok(None)
        }
        #[cfg(not(target_os = "windows"))]
        {
            Ok(None)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Settles edge-dock detection ONLY AFTER the user finishes dragging and releases the mouse button.
/// Supports LEFT, RIGHT, and TOP screen-edge docking.
fn spawn_edge_dock_settler(app: AppHandle, dock_arc: Arc<Mutex<DockRuntime>>) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(90));

        let candidate = {
            let Ok(mut dock) = dock_arc.lock() else { continue };
            let Some(moved_at) = dock.pending_move_at else { continue };
            if moved_at.elapsed() < Duration::from_millis(160) || is_left_mouse_down() {
                continue;
            }
            if dock
                .internal_move_until
                .map(|t| Instant::now() < t)
                .unwrap_or(false)
            {
                dock.pending_move_at = None;
                dock.pending_move_pos = None;
                continue;
            }
            let pos = dock.pending_move_pos.take();
            dock.pending_move_at = None;
            (pos, dock.auto_fold, dock.docked_side.clone(), dock.peeking)
        };

        let (Some(pos), auto_fold, docked_side, peeking) = candidate else {
            continue;
        };

        let Some(win) = app.get_webview_window("main") else {
            continue;
        };
        if win.is_maximized().unwrap_or(false) {
            continue;
        }
        let (Ok(Some(monitor)), Ok(size)) = (win.current_monitor(), win.outer_size()) else {
            continue;
        };

        let scale = monitor.scale_factor().max(1.0);
        let area = monitor.work_area();
        let wa_x = area.position.x;
        let wa_y = area.position.y;
        let wa_w = area.size.width as i32;
        let left_dist = pos.x - wa_x;
        let right_dist = (wa_x + wa_w) - (pos.x + size.width as i32);
        let top_dist = pos.y - wa_y;

        let snap_threshold = (18.0 * scale) as i32;
        let undock_threshold = (56.0 * scale) as i32;

        if peeking {
            let moved_away = match docked_side.as_deref() {
                Some("left") => left_dist > undock_threshold,
                Some("right") => right_dist > undock_threshold,
                Some("top") => top_dist > undock_threshold,
                _ => false,
            };
            if moved_away {
                if let Ok(mut d) = dock_arc.lock() {
                    d.docked_side = None;
                    d.peeking = false;
                    d.peeking_since = None;
                    d.saved_width = size.width;
                    d.saved_height = size.height;
                    d.saved_x = pos.x;
                    d.saved_y = pos.y;
                }
                emit_dock_state(&app, None, false);
            }
        } else if docked_side.is_none() && auto_fold {
            if top_dist <= snap_threshold {
                let _ = apply_dock_collapse(&app, &dock_arc, "top");
            } else if left_dist <= snap_threshold {
                let _ = apply_dock_collapse(&app, &dock_arc, "left");
            } else if right_dist <= snap_threshold {
                let _ = apply_dock_collapse(&app, &dock_arc, "right");
            }
        }
    });
}

fn spawn_daily_file_watcher(app: AppHandle, base_dir: PathBuf, recent_writes: Arc<Mutex<HashMap<String, Instant>>>) {
    let daily_dir = base_dir.join("daily");
    let proj_dir = base_dir.join("projects");
    std::thread::spawn(move || {
        let (tx, rx) = std::sync::mpsc::channel();
        let Ok(mut watcher) = RecommendedWatcher::new(tx, Config::default()) else {
            return;
        };
        let _ = watcher.watch(&daily_dir, RecursiveMode::NonRecursive);
        let _ = watcher.watch(&proj_dir, RecursiveMode::NonRecursive);
        for res in rx {
            if let Ok(Event { kind, paths, .. }) = res {
                if !matches!(kind, EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_)) {
                    continue;
                }
                for path in paths {
                    if path.extension().and_then(|s| s.to_str()) != Some("md") {
                        continue;
                    }
                    let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                        continue;
                    };
                    let parent_name = path
                        .parent()
                        .and_then(|p| p.file_name())
                        .and_then(|s| s.to_str())
                        .unwrap_or("");

                    if parent_name == "daily" && is_valid_date_name(stem) {
                        let key = format!("daily:{}", stem);
                        let is_self = recent_writes
                            .lock()
                            .ok()
                            .and_then(|m| m.get(&key).copied())
                            .map(|t| t.elapsed() < Duration::from_millis(850))
                            .unwrap_or(false);
                        if is_self {
                            continue;
                        }
                        let content = fs::read_to_string(&path).unwrap_or_default();
                        let _ = app.emit(
                            "flownote://file-changed",
                            FileChangedPayload {
                                date: stem.to_string(),
                                content,
                            },
                        );
                    } else if parent_name == "projects" && is_valid_project_id(stem) {
                        let key = format!("proj:{}", stem);
                        let is_self = recent_writes
                            .lock()
                            .ok()
                            .and_then(|m| m.get(&key).copied())
                            .map(|t| t.elapsed() < Duration::from_millis(850))
                            .unwrap_or(false);
                        if is_self {
                            continue;
                        }
                        if path.exists() {
                            let content = fs::read_to_string(&path).unwrap_or_default();
                            let _ = app.emit(
                                "flownote://project-changed",
                                ProjectChangedPayload {
                                    id: stem.to_string(),
                                    content,
                                },
                            );
                        } else {
                            let _ = app.emit("flownote://project-deleted", stem.to_string());
                        }
                    }
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let base_dir = resolve_flownote_dir();
    let _ = ensure_layout(&base_dir);

    let recent_self_writes = Arc::new(Mutex::new(HashMap::new()));
    let dock = Arc::new(Mutex::new(DockRuntime::default()));

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState {
            base_dir: base_dir.clone(),
            recent_self_writes: recent_self_writes.clone(),
            dock: dock.clone(),
        })
        .setup(move |app| {
            let handle = app.handle().clone();

            // 1. Start watching ~/FlowNote/daily/*.md for Codex MCP updates
            spawn_daily_file_watcher(handle.clone(), base_dir.clone(), recent_self_writes.clone());

            // 2. Start edge-dock post-drag settler thread (left / right / top)
            spawn_edge_dock_settler(handle.clone(), dock.clone());

            // 3. Register System Tray icon
            let show_item = MenuItem::with_id(app, "show", "显示 / 聚焦 Timeflow", true, None::<&str>)?;
            let undock_item = MenuItem::with_id(app, "undock", "取消贴边并居中", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出 Timeflow", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &undock_item, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .tooltip("Timeflow - 置顶时间工作流 (Alt+Shift+N)")
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "undock" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let state = app.state::<AppState>();
                            let _ = undock_window(app.clone(), state);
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
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            if w.is_visible().unwrap_or(false) {
                                if let Some(aw) = app.get_webview_window("appearance") {
                                    let _ = aw.hide();
                                    let _ = app.emit("flownote://appearance-visibility", false);
                                }
                                let _ = w.hide();
                            } else {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                    }
                })
                .build(app)?;

            // 4. Global shortcut Alt+Shift+N to toggle window visibility
            let shortcut = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyN);
            let _ = app.global_shortcut().on_shortcut(shortcut, move |app, _sc, event| {
                if event.state() == ShortcutState::Pressed {
                    if let Some(w) = app.get_webview_window("main") {
                        if w.is_visible().unwrap_or(false) {
                            if let Some(aw) = app.get_webview_window("appearance") {
                                let _ = aw.hide();
                                let _ = app.emit("flownote://appearance-visibility", false);
                            }
                            let _ = w.hide();
                        } else {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                }
            });

            // 5. Passively record window moves & guard against accidental OS maximize
            if let Some(main_win) = app.get_webview_window("main") {
                let dock_arc = dock.clone();
                let win_handle = handle.clone();
                main_win.on_window_event(move |event| match event {
                    WindowEvent::Moved(pos) => {
                        if let Ok(mut d) = dock_arc.lock() {
                            if d.internal_move_until
                                .map(|t| Instant::now() < t)
                                .unwrap_or(false)
                            {
                                return;
                            }
                            d.pending_move_pos = Some(*pos);
                            d.pending_move_at = Some(Instant::now());
                        }
                    }
                    WindowEvent::Resized(size) => {
                        let is_max = win_handle
                            .get_webview_window("main")
                            .map(|w| w.is_maximized().unwrap_or(false))
                            .unwrap_or(false);
                        let _ = win_handle.emit(
                            "flownote://maximize-changed",
                            MaximizeChangedPayload {
                                label: "main".to_string(),
                                maximized: is_max,
                            },
                        );
                        if !is_max {
                            if let Ok(mut d) = dock_arc.lock() {
                                if d.docked_side.is_none() && size.width > 240 && size.height > 240 {
                                    d.saved_width = size.width;
                                    d.saved_height = size.height;
                                }
                            }
                        }
                    }
                    WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => {
                        if let Some(aw) = win_handle.get_webview_window("appearance") {
                            let _ = aw.hide();
                            let _ = win_handle.emit("flownote://appearance-visibility", false);
                        }
                    }
                    _ => {}
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_flownote_dir,
            save_image_asset,
            load_all_notes,
            save_day_note,
            load_all_projects,
            save_project_file,
            delete_project_file,
            append_meta_log,
            load_settings,
            save_settings,
            load_footprints,
            save_footprints,
            list_custom_fonts,
            open_flownote_dir,
            set_always_on_top,
            set_edge_auto_fold,
            dock_window_edge,
            peek_docked_window,
            unpeek_docked_window,
            undock_window,
            open_appearance_window,
            toggle_appearance_window,
            close_appearance_window,
            open_project_window,
            close_project_window,
            toggle_maximize_window,
            hide_to_tray,
            send_windows_notification,
            detect_local_coordinates
        ])
        .run(tauri::generate_context!())
        .expect("error while running FlowNote");
}
