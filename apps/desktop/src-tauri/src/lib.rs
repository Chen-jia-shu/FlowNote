mod data_backup;
mod data_lock;
use data_lock::{DataLock, atomic_bytes};
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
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
    fn SetWindowPos(
        h_wnd: isize,
        h_wnd_insert_after: isize,
        x: i32,
        y: i32,
        cx: i32,
        cy: i32,
        u_flags: u32,
    ) -> i32;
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
    saw_user_drag: bool,
    was_minimized: bool,
    last_is_maximized: bool,
    anim_gen: Arc<AtomicU64>,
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
            saw_user_drag: false,
            was_minimized: false,
            last_is_maximized: false,
            anim_gen: Arc::new(AtomicU64::new(0)),
        }
    }
}

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrashItem {
    trash_key: String,
    id: String,
    title: String,
    deleted_at: String,
    epoch_ms: u64,
    preview: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RestoredProjectInfo {
    id: String,
    title: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackupInfo {
    name: String,
    file_count: usize,
    path: String,
}

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseAssetInfo {
    name: String,
    download_url: String,
    size: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateCheckResult {
    current_version: String,
    latest_version: String,
    has_update: bool,
    release_url: String,
    notes: String,
    published_at: String,
    assets: Vec<ReleaseAssetInfo>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgressPayload {
    stage: String,
    message: String,
}

struct AppState {
    base_dir: Arc<Mutex<PathBuf>>,
    recent_self_writes: Arc<Mutex<HashMap<String, Instant>>>,
    dock: Arc<Mutex<DockRuntime>>,
    watcher_gen: Arc<AtomicU64>,
}

fn current_base_dir(state: &State<'_, AppState>) -> PathBuf {
    state
        .base_dir
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| resolve_flownote_dir())
}

fn bootstrap_config_path() -> PathBuf {
    if let Ok(env_cfg) = std::env::var("FLOWNOTE_CONFIG_PATH") {
        if !env_cfg.trim().is_empty() {
            return PathBuf::from(env_cfg.trim());
        }
    }
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
    home.join(".timeflow-config.json")
}

/// 4-level data directory resolution shared with MCP server:
/// 1. FLOWNOTE_DIR env var
/// 2. ~/.timeflow-config.json { "dataDir": "..." }
/// 3. Existing ~/FlowNote (seamless upgrade for existing users)
/// 4. Default ~/Timeflow for brand-new users
fn resolve_flownote_dir() -> PathBuf {
    if let Ok(env_dir) = std::env::var("FLOWNOTE_DIR") {
        if !env_dir.trim().is_empty() {
            return PathBuf::from(env_dir.trim());
        }
    }
    let cfg_path = bootstrap_config_path();
    if let Ok(raw) = fs::read_to_string(&cfg_path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(dir) = val.get("dataDir").and_then(|v| v.as_str()) {
                if !dir.trim().is_empty() {
                    return PathBuf::from(dir.trim());
                }
            }
        }
    }
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
    let legacy = home.join("FlowNote");
    if legacy.exists() {
        return legacy;
    }
    home.join("Timeflow")
}

fn update_bootstrap_config(
    data_dir: Option<&Path>,
    app_dir: Option<&Path>,
    mcp_path: Option<&Path>,
) -> Result<(), String> {
    let cfg_path = bootstrap_config_path();
    let mut obj = fs::read_to_string(&cfg_path)
        .ok()
        .and_then(|raw| {
            serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&raw).ok()
        })
        .unwrap_or_default();

    if let Some(d) = data_dir {
        obj.insert(
            "dataDir".to_string(),
            serde_json::Value::String(d.to_string_lossy().to_string()),
        );
    }
    if let Some(a) = app_dir {
        obj.insert(
            "appDir".to_string(),
            serde_json::Value::String(a.to_string_lossy().to_string()),
        );
    }
    if let Some(m) = mcp_path {
        obj.insert(
            "mcpPath".to_string(),
            serde_json::Value::String(m.to_string_lossy().to_string()),
        );
    }
    obj.insert(
        "appVersion".to_string(),
        serde_json::Value::String(env!("CARGO_PKG_VERSION").to_string()),
    );

    let next_text = format!(
        "{}\n",
        serde_json::to_string_pretty(&serde_json::Value::Object(obj)).map_err(|e| e.to_string())?
    );
    if fs::read_to_string(&cfg_path).ok().as_deref() == Some(next_text.as_str()) {
        return Ok(());
    }
    fs::write(&cfg_path, next_text).map_err(|e| e.to_string())
}

fn save_bootstrap_data_dir(dir: &Path) -> Result<(), String> {
    update_bootstrap_config(Some(dir), None, None)
}

/// Syncs the bundled `flownote-mcp.mjs` beside the running executable into `<dataDir>/mcp/flownote-mcp.mjs`
/// so Codex / Claude / Cursor MCP always points to a fixed path that never breaks when the portable folder moves.
fn sync_bundled_mcp_to_data_dir(base_dir: &Path) {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let old_exe = PathBuf::from(format!("{}.old", exe.to_string_lossy()));
    if old_exe.exists() {
        let _ = fs::remove_file(&old_exe);
    }
    let Some(exe_dir) = exe.parent() else {
        return;
    };
    let candidates = [
        exe_dir.join("flownote-mcp.mjs"),
        exe_dir.join("resources").join("flownote-mcp.mjs"),
    ];
    let stable_dir = base_dir.join("mcp");
    let stable_mcp = stable_dir.join("flownote-mcp.mjs");

    if let Some(src) = candidates.into_iter().find(|p| p.exists()) {
        if fs::create_dir_all(&stable_dir).is_ok() {
            if let Ok(src_bytes) = fs::read(&src) {
                let needs_write = fs::read(&stable_mcp)
                    .map(|cur| cur != src_bytes)
                    .unwrap_or(true);
                if needs_write {
                    let _ = fs::write(&stable_mcp, &src_bytes);
                }
                // Also keep legacy filename synced if user's existing MCP config references it
                let legacy_mcp = stable_dir.join("timeflow-mcp.mjs");
                if legacy_mcp.exists() {
                    let legacy_needs_write = fs::read(&legacy_mcp)
                        .map(|cur| cur != src_bytes)
                        .unwrap_or(true);
                    if legacy_needs_write {
                        let _ = fs::write(&legacy_mcp, &src_bytes);
                    }
                }
            }
        }
    }

    let recorded_mcp = if stable_mcp.exists() {
        Some(stable_mcp.as_path())
    } else {
        None
    };
    let _ = update_bootstrap_config(None, Some(exe_dir), recorded_mcp);
}

fn ensure_layout(base_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(base_dir.join("daily")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join("projects")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join("assets")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join("fonts")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join(".flownote").join("trash")).map_err(|e| e.to_string())?;
    fs::create_dir_all(base_dir.join(".flownote").join("backups")).map_err(|e| e.to_string())?;
    Ok(())
}

fn is_valid_date_name(date: &str) -> bool {
    let bytes = date.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes
            .iter()
            .enumerate()
            .all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
}

fn is_valid_project_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn atomic_write_file(target: &Path, content: &str) -> Result<(), String> {
    atomic_bytes(target, content.as_bytes())
}


fn persistence_path(base:&Path,kind:&str,id:&str)->Result<PathBuf,String>{
    match kind{
        "daily" if is_valid_date_name(id)=>Ok(base.join("daily").join(format!("{}.md",id))),
        "project" if is_valid_project_id(id)=>Ok(base.join("projects").join(format!("{}.md",id))),
        "settings"|"footprints"|"snippets"|"inspiration-pool"|"task-runs"=>Ok(base.join(".flownote").join(format!("{}.json",kind))),
        _=>Err("Invalid persistence document".into())
    }
}
fn read_optional(path:&Path)->Result<Option<String>,String>{
    match fs::read_to_string(path){Ok(s)=>Ok(Some(s)),Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(None),Err(e)=>Err(e.to_string())}
}
fn check_root(base:&Path,expected:&str)->Result<(),String>{if base.to_string_lossy()!=expected{return Err("DATA_DIR_CHANGED: unsafe persistence target".into())}Ok(())}
fn check_expected(path:&Path,expected:&Option<String>)->Result<(),String>{
    if &read_optional(path)?!=expected{return Err("STALE_WRITE: document changed".into())} Ok(())
}
#[tauri::command]
async fn read_persistence_document(state:State<'_,AppState>,kind:String,id:String,expected_root:String)->Result<Option<String>,String>{
    let base=current_base_dir(&state);check_root(&base,&expected_root)?;let _guard=DataLock::acquire(&base)?;read_optional(&persistence_path(&base,&kind,&id)?)
}
fn normalize_markdown_eol(content: &str) -> String {
    content.replace("\r\n", "\n").replace('\r', "\n")
}
fn resolve_reusable_conflict_path(root: &Path, candidate: &str) -> Option<PathBuf> {
    let conflicts_dir = root.join(".flownote").join("conflicts");
    let cand_path = PathBuf::from(candidate);
    if cand_path.parent()? != conflicts_dir.as_path() {
        return None;
    }
    let name = cand_path.file_name()?.to_str()?;
    if name.is_empty()
        || !name.ends_with(".json")
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
    {
        return None;
    }
    if cand_path.is_file() {
        Some(cand_path)
    } else {
        None
    }
}
fn persist_day_note_inner(
    base_dir: &Path,
    date: &str,
    content: &str,
    expected: &Option<String>,
) -> Result<Option<String>, String> {
    let target = base_dir.join("daily").join(format!("{}.md", date));
    check_expected(&target, expected)?;
    if content.trim().is_empty() {
        // Do not silently report absence (or emit a deletion record) when
        // Windows denies removing an in-use file. The caller must keep the
        // source and the transaction open; only actual deletion can commit it.
        match fs::remove_file(&target) {
            Ok(()) => {
                let _ = append_jsonl_entry(
                    base_dir,
                    "deletions.jsonl",
                    &serde_json::json!({
                        "epochMs": now_epoch_ms(),
                        "kind": "daily",
                        "id": date,
                        "reason": "emptied"
                    }),
                );
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.to_string()),
        }
        return Ok(None);
    }
    let normalized = format!("{}\n", normalize_markdown_eol(content).trim_end());
    atomic_write_file(&target, &normalized)?;
    Ok(Some(normalized))
}
#[tauri::command]
async fn record_persistence_conflict(
    state: State<'_, AppState>,
    kind: String,
    id: String,
    base: Option<String>,
    attempted: String,
    reason: String,
    expected_root: String,
    reuse_path: Option<String>,
    operation: Option<serde_json::Value>,
) -> Result<String, String> {
    let root = current_base_dir(&state);
    check_root(&root, &expected_root)?;
    let _guard = DataLock::acquire(&root)?;
    let path = persistence_path(&root, &kind, &id)?;
    // A failed target may be unreadable (for example a directory occupies the
    // path). Still preserve the attempted recovery copy and explicitly mark that
    // the remote bytes could not be read, rather than invent a null baseline.
    let (current, current_read_error) = match read_optional(&path) {
        Ok(raw) => (raw, None),
        Err(error) => (None, Some(error)),
    };
    let conflict = reuse_path
        .as_deref()
        .and_then(|cand| resolve_reusable_conflict_path(&root, cand))
        .unwrap_or_else(|| {
            root.join(".flownote")
                .join("conflicts")
                .join(format!("{}.json", data_lock::unique_token()))
        });
    let data = serde_json::json!({
        "kind": kind,
        "id": id,
        "base": base,
        "current": current,
        "attempted": attempted,
        "reason": reason,
        "operation": operation,
        "currentReadError": current_read_error
    });
    atomic_write_file(
        &conflict,
        &serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?,
    )?;
    Ok(conflict.to_string_lossy().to_string())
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
    let base_dir = current_base_dir(&state);
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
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
        if !base_dir.join("assets").join(&candidate).exists() {
            break candidate;
        }
        seq += 1;
    };
    let target = base_dir.join("assets").join(&file_name);
    atomic_bytes(&target, &bytes)?;
    Ok(format!("assets/{}", file_name))
}

fn sanitize_attachment_filename(raw_name: &str) -> String {
    let base = Path::new(raw_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("attachment.bin");
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "attachment.bin".to_string()
    } else {
        trimmed.chars().take(120).collect()
    }
}

fn resolve_safe_asset_path(base_dir: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let norm = rel_path
        .trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_start_matches('/')
        .to_string();
    if norm.is_empty()
        || norm.contains(':')
        || norm.split('/').any(|seg| seg == ".." || seg.is_empty())
    {
        return Err("Invalid asset relative path".to_string());
    }
    let resolved_base = base_dir
        .canonicalize()
        .unwrap_or_else(|_| base_dir.to_path_buf());
    let candidate = base_dir.join(&norm);
    if candidate.exists() {
        let resolved_cand = candidate
            .canonicalize()
            .unwrap_or_else(|_| candidate.clone());
        if !resolved_cand.starts_with(&resolved_base) {
            return Err("Asset path outside data directory".to_string());
        }
    }
    Ok(candidate)
}

#[cfg(target_os = "windows")]
fn strip_windows_verbatim_prefix(path: &Path) -> String {
    let s = path.to_string_lossy().to_string();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{}", rest)
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        s
    }
}

#[tauri::command]
fn save_file_asset(
    state: State<'_, AppState>,
    data_base64: String,
    file_name: String,
) -> Result<String, String> {
    let base_dir = current_base_dir(&state);
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    let files_dir = base_dir.join("assets").join("files");
    fs::create_dir_all(&files_dir).map_err(|e| e.to_string())?;

    let raw_b64 = match data_base64.find(',') {
        Some(idx) if data_base64.starts_with("data:") => &data_base64[idx + 1..],
        _ => data_base64.as_str(),
    };
    let bytes = decode_base64(raw_b64)?;
    if bytes.is_empty() {
        return Err("Empty attachment payload".to_string());
    }
    if bytes.len() > 50 * 1024 * 1024 {
        return Err("Attachment exceeds 50 MB limit".to_string());
    }

    let safe_name = sanitize_attachment_filename(&file_name);
    let path_obj = Path::new(&safe_name);
    let stem = path_obj
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = path_obj.extension().and_then(|s| s.to_str()).unwrap_or("");

    let mut seq: u32 = 0;
    let final_name = loop {
        let cand = if seq == 0 {
            safe_name.clone()
        } else if ext.is_empty() {
            format!("{}_{}", stem, seq)
        } else {
            format!("{}_{}.{}", stem, seq, ext)
        };
        if !files_dir.join(&cand).exists() {
            break cand;
        }
        seq += 1;
    };
    let target = files_dir.join(&final_name);
    atomic_bytes(&target, &bytes)?;
    Ok(format!("assets/files/{}", final_name))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedFileAsset {
    rel_path: String,
    file_name: String,
    is_image: bool,
    size_bytes: u64,
}

#[tauri::command]
fn import_file_asset_from_path(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<ImportedFileAsset, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("文件路径为空".to_string());
    }
    let src_path = PathBuf::from(trimmed);
    if !src_path.exists() {
        return Err(format!("文件不存在：{}", trimmed));
    }
    let meta = fs::metadata(&src_path).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        return Err("暂不支持直接拖入文件夹，请拖入单个或多个文件".to_string());
    }
    let size_bytes = meta.len();
    if size_bytes == 0 {
        return Err("不能添加空文件".to_string());
    }
    if size_bytes > 50 * 1024 * 1024 {
        return Err("单个附件超过 50 MB 上限".to_string());
    }

    let base_dir = current_base_dir(&state);
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;

    let raw_name = src_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("attachment.bin")
        .to_string();
    let safe_name = sanitize_attachment_filename(&raw_name);
    let path_obj = Path::new(&safe_name);
    let ext_lower = path_obj
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let is_image = matches!(
        ext_lower.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" | "avif"
    );

    if is_image {
        let assets_dir = base_dir.join("assets");
        fs::create_dir_all(&assets_dir).map_err(|e| e.to_string())?;
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let mut seq: u32 = 0;
        let final_name = loop {
            let cand = if seq == 0 {
                format!("img_{}.{}", ts, ext_lower)
            } else {
                format!("img_{}_{}.{}", ts, seq, ext_lower)
            };
            if !assets_dir.join(&cand).exists() {
                break cand;
            }
            seq += 1;
        };
        let target = assets_dir.join(&final_name);
        fs::copy(&src_path, &target).map_err(|e| e.to_string())?;
        return Ok(ImportedFileAsset {
            rel_path: format!("assets/{}", final_name),
            file_name: raw_name,
            is_image: true,
            size_bytes,
        });
    }

    let files_dir = base_dir.join("assets").join("files");
    fs::create_dir_all(&files_dir).map_err(|e| e.to_string())?;
    let stem = path_obj
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = path_obj.extension().and_then(|s| s.to_str()).unwrap_or("");
    let mut seq: u32 = 0;
    let final_name = loop {
        let cand = if seq == 0 {
            safe_name.clone()
        } else if ext.is_empty() {
            format!("{}_{}", stem, seq)
        } else {
            format!("{}_{}.{}", stem, seq, ext)
        };
        if !files_dir.join(&cand).exists() {
            break cand;
        }
        seq += 1;
    };
    let target = files_dir.join(&final_name);
    fs::copy(&src_path, &target).map_err(|e| e.to_string())?;
    Ok(ImportedFileAsset {
        rel_path: format!("assets/files/{}", final_name),
        file_name: raw_name,
        is_image: false,
        size_bytes,
    })
}

#[tauri::command]
fn open_asset_file(state: State<'_, AppState>, rel_path: String) -> Result<(), String> {
    let base_dir = current_base_dir(&state);
    let target = resolve_safe_asset_path(&base_dir, &rel_path)?;
    if !target.exists() {
        return Err(format!("附件不存在：{}", rel_path));
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let path_str = strip_windows_verbatim_prefix(&target);
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path_str])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&target)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&target)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn reveal_asset_file(state: State<'_, AppState>, rel_path: String) -> Result<(), String> {
    let base_dir = current_base_dir(&state);
    let target = resolve_safe_asset_path(&base_dir, &rel_path)?;
    if !target.exists() {
        return Err(format!("附件不存在：{}", rel_path));
    }
    #[cfg(target_os = "windows")]
    {
        let path_str = strip_windows_verbatim_prefix(&target);
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path_str))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &target.to_string_lossy()])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        if let Some(parent) = target.parent() {
            std::process::Command::new("xdg-open")
                .arg(parent)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn read_text_asset(state: State<'_, AppState>, rel_path: String) -> Result<String, String> {
    let base_dir = current_base_dir(&state);
    let target = resolve_safe_asset_path(&base_dir, &rel_path)?;
    if !target.exists() {
        return Err(format!("附件不存在：{}", rel_path));
    }
    let meta = fs::metadata(&target).map_err(|e| e.to_string())?;
    if meta.len() > 512 * 1024 {
        return Err("文件大于 512 KB，请点击「打开」用系统应用查看。".to_string());
    }
    let bytes = fs::read(&target).map_err(|e| e.to_string())?;
    if bytes.iter().take(4096).any(|&b| b == 0) {
        return Err("该文件为二进制文件，请点击「打开」用系统应用查看。".to_string());
    }
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

#[tauri::command]
fn get_flownote_dir(state: State<'_, AppState>) -> String {
    current_base_dir(&state).to_string_lossy().to_string()
}

#[tauri::command]
fn load_all_notes(state: State<'_, AppState>) -> Result<HashMap<String, String>, String> {
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let daily_dir = base_dir.join("daily");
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
    let base_dir = current_base_dir(&state);
    let _guard = DataLock::acquire(&base_dir)?;
    let parsed: serde_json::Value = serde_json::from_str(&entry_json).map_err(|e| e.to_string())?;
    append_jsonl_entry(&base_dir, &log_name, &parsed)
}

#[tauri::command]
async fn save_day_note(
    state: State<'_, AppState>,
    date: String,
    content: String,
    expected: Option<String>,
    expected_root: String,
) -> Result<Option<String>, String> {
    if !is_valid_date_name(&date) {
        return Err(format!("Invalid date: {}", date));
    }
    let base_dir = current_base_dir(&state);
    check_root(&base_dir, &expected_root)?;
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;

    let persisted = persist_day_note_inner(&base_dir, &date, &content, &expected)?;
    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert(format!("daily:{}", date), Instant::now());
    }
    Ok(persisted)
}

#[tauri::command]
fn load_all_projects(state: State<'_, AppState>) -> Result<HashMap<String, String>, String> {
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let proj_dir = base_dir.join("projects");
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
async fn save_project_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    content: String,
    expected: Option<String>,
    expected_root: String,
) -> Result<String, String> {
    if !is_valid_project_id(&id) {
        return Err(format!("Invalid project id: {}", id));
    }
    let base_dir = current_base_dir(&state);
    check_root(&base_dir, &expected_root)?;
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    let target = base_dir.join("projects").join(format!("{}.md", id));
    check_expected(&target, &expected)?;

    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert(format!("proj:{}", id), Instant::now());
    }

    let normalized = format!("{}\n", normalize_markdown_eol(&content).trim_end());
    atomic_write_file(&target, &normalized)?;
    let _ = app.emit(
        "flownote://project-changed",
        ProjectChangedPayload {
            id,
            content: normalized.clone(),
        },
    );
    Ok(normalized)
}

fn extract_and_remove_project_footprints(
    base_dir: &Path,
    project_id: &str,
    fallback_snapshot: Option<&str>,
) -> (Option<String>, Option<String>) {
    let fp_path = base_dir.join(".flownote").join("footprints.json");
    let mut disk_map: serde_json::Map<String, serde_json::Value> = fs::read_to_string(&fp_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();

    let mut saved_slice = serde_json::Map::new();
    let mut disk_changed = false;
    let mut empty_dates = Vec::new();

    for (date_key, day_val) in disk_map.iter_mut() {
        if let Some(day_obj) = day_val.as_object_mut() {
            if let Some(entry) = day_obj.remove(project_id) {
                saved_slice.insert(date_key.clone(), entry);
                disk_changed = true;
                if day_obj.is_empty() {
                    empty_dates.push(date_key.clone());
                }
            }
        }
    }
    for d in empty_dates {
        disk_map.remove(&d);
    }

    // Merge optional frontend in-memory snapshot (covers edits still inside the 220ms debounce window)
    if let Some(raw_snap) = fallback_snapshot {
        if let Ok(serde_json::Value::Object(snap_map)) = serde_json::from_str::<serde_json::Value>(raw_snap) {
            for (date_key, entry) in snap_map {
                if entry.is_object() {
                    saved_slice.insert(date_key, entry);
                }
            }
        }
    }

    let updated_disk_json = if disk_changed {
        serde_json::to_string_pretty(&serde_json::Value::Object(disk_map))
            .ok()
            .and_then(|serialized| {
                if atomic_write_file(&fp_path, &serialized).is_ok() {
                    Some(serialized)
                } else {
                    None
                }
            })
    } else {
        None
    };

    let saved_slice_json = if !saved_slice.is_empty() {
        serde_json::to_string_pretty(&serde_json::Value::Object(saved_slice)).ok()
    } else {
        None
    };

    (saved_slice_json, updated_disk_json)
}

fn merge_restored_project_footprints(
    base_dir: &Path,
    target_id: &str,
    saved_slice_json: &str,
) -> Result<Option<String>, String> {
    let Ok(serde_json::Value::Object(slice_map)) = serde_json::from_str::<serde_json::Value>(saved_slice_json) else {
        return Ok(None);
    };
    if slice_map.is_empty() {
        return Ok(None);
    }

    let fp_path = base_dir.join(".flownote").join("footprints.json");
    let mut disk_map: serde_json::Map<String, serde_json::Value> = fs::read_to_string(&fp_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();

    for (date_key, mut fp_entry) in slice_map {
        if let Some(obj) = fp_entry.as_object_mut() {
            obj.insert(
                "projectId".to_string(),
                serde_json::Value::String(target_id.to_string()),
            );
        } else {
            continue;
        }
        let day_val = disk_map
            .entry(date_key)
            .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
        if !day_val.is_object() {
            *day_val = serde_json::Value::Object(serde_json::Map::new());
        }
        if let Some(day_obj) = day_val.as_object_mut() {
            day_obj.insert(target_id.to_string(), fp_entry);
        }
    }

    let serialized = serde_json::to_string_pretty(&serde_json::Value::Object(disk_map))
        .map_err(|e| e.to_string())?;
    atomic_write_file(&fp_path, &serialized)?;
    Ok(Some(serialized))
}

#[tauri::command]
fn delete_project_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    title: Option<String>,
    deleted_at: Option<String>,
    footprints_snapshot: Option<String>,
) -> Result<(), String> {
    if !is_valid_project_id(&id) {
        return Err(format!("Invalid project id: {}", id));
    }
    let base_dir = current_base_dir(&state);
    let _guard = DataLock::acquire(&base_dir)?;
    let _ = ensure_layout(&base_dir);
    let target = base_dir.join("projects").join(format!("{}.md", id));
    let mut emitted_fp: Option<String> = None;
    if target.exists() {
        let raw_content = fs::read_to_string(&target).unwrap_or_default();
        let mut resolved_title = title.unwrap_or_default();
        if resolved_title.trim().is_empty() {
            for line in raw_content.lines() {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix("# ") {
                    resolved_title = rest.trim().to_string();
                    break;
                }
            }
        }
        if resolved_title.trim().is_empty() {
            resolved_title = id.clone();
        }
        let epoch_ms = now_epoch_ms();
        let deleted_ts = deleted_at.unwrap_or_else(|| utc_ymd_hms().replace('_', " "));
        let preview: String = raw_content
            .lines()
            .filter(|l| {
                let t = l.trim();
                !t.is_empty() && !t.starts_with('#') && !t.starts_with("<!--")
            })
            .take(2)
            .collect::<Vec<_>>()
            .join(" · ")
            .chars()
            .take(120)
            .collect();

        // Soft-delete into .flownote/trash/ (retained 30 days), including this project's footprints slice
        let trash_key = format!("{}__{}", id, epoch_ms);
        let trash_dir = base_dir.join(".flownote").join("trash");
        let _ = fs::create_dir_all(&trash_dir);
        let _ = fs::write(trash_dir.join(format!("{}.md", trash_key)), &raw_content);
        let (saved_fp_slice, updated_fp_disk) = extract_and_remove_project_footprints(
            &base_dir,
            &id,
            footprints_snapshot.as_deref(),
        );
        if let Some(fp_slice) = saved_fp_slice {
            let _ = fs::write(trash_dir.join(format!("{}.footprints", trash_key)), fp_slice);
        }
        emitted_fp = updated_fp_disk;

        let meta = TrashItem {
            trash_key: trash_key.clone(),
            id: id.clone(),
            title: resolved_title.clone(),
            deleted_at: deleted_ts.clone(),
            epoch_ms,
            preview,
        };
        if let Ok(meta_json) = serde_json::to_string_pretty(&meta) {
            let _ = fs::write(trash_dir.join(format!("{}.json", trash_key)), meta_json);
        }

        let _ = append_jsonl_entry(
            &base_dir,
            "deletions.jsonl",
            &serde_json::json!({
                "ts": deleted_ts,
                "epochMs": epoch_ms,
                "kind": "project",
                "id": id,
                "title": resolved_title,
                "trashKey": trash_key,
                "reason": "deleted_by_user"
            }),
        );
        let _ = fs::remove_file(&target);
    }
    let label = format!("proj-{}", id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.hide();
    }
    if let Some(updated_fp) = emitted_fp {
        let _ = app.emit("flownote://footprints-changed", updated_fp);
    }
    let _ = app.emit("flownote://project-deleted", id);
    Ok(())
}

#[tauri::command]
fn load_settings(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let path = base_dir.join(".flownote").join("settings.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_settings(state: State<'_, AppState>, content: String, expected: Option<String>, expected_root: String) -> Result<String, String> {
    let base_dir = current_base_dir(&state);
    check_root(&base_dir,&expected_root)?;
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert("meta:settings".to_string(), Instant::now());
    }
    let path = base_dir.join(".flownote").join("settings.json");
    check_expected(&path, &expected)?;
    atomic_write_file(&path, &content)?;
    Ok(content)
}

#[tauri::command]
async fn load_footprints(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let base_dir = current_base_dir(&state);
    let _guard=DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    let path = base_dir.join(".flownote").join("footprints.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_footprints(
    app: AppHandle,
    state: State<'_, AppState>,
    content: String, expected: Option<String>, expected_root: String,
) -> Result<String, String> {
    let base_dir = current_base_dir(&state);
    check_root(&base_dir,&expected_root)?;
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    let path = base_dir.join(".flownote").join("footprints.json");
    check_expected(&path, &expected)?;
    atomic_write_file(&path, &content)?;
    let _ = app.emit("flownote://footprints-changed", content.clone());
    Ok(content)
}

#[tauri::command]
fn load_snippets(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let path = base_dir.join(".flownote").join("snippets.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_snippets(
    app: AppHandle,
    state: State<'_, AppState>,
    content: String, expected: Option<String>, expected_root: String,
) -> Result<String, String> {
    let base_dir = current_base_dir(&state);
    check_root(&base_dir,&expected_root)?;
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert("meta:snippets".to_string(), Instant::now());
    }
    let path = base_dir.join(".flownote").join("snippets.json");
    check_expected(&path, &expected)?;
    atomic_write_file(&path, &content)?;
    let _ = app.emit("flownote://snippets-changed", content.clone());
    Ok(content)
}

#[tauri::command]
fn load_inspiration_pool(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let path = base_dir.join(".flownote").join("inspiration-pool.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_inspiration_pool(
    app: AppHandle,
    state: State<'_, AppState>,
    content: String, expected: Option<String>, expected_root: String,
) -> Result<String, String> {
    let base_dir = current_base_dir(&state);
    check_root(&base_dir,&expected_root)?;
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert("meta:inspiration".to_string(), Instant::now());
    }
    let path = base_dir.join(".flownote").join("inspiration-pool.json");
    check_expected(&path, &expected)?;
    atomic_write_file(&path, &content)?;
    let _ = app.emit("flownote://inspiration-changed", content.clone());
    Ok(content)
}

#[tauri::command]
async fn load_task_runs(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let base_dir = current_base_dir(&state);
    let _guard=DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    let path = base_dir.join(".flownote").join("task-runs.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_task_runs(
    app: AppHandle,
    state: State<'_, AppState>,
    content: String, expected: Option<String>, expected_root: String,
) -> Result<String, String> {
    let base_dir = current_base_dir(&state);
    check_root(&base_dir,&expected_root)?;
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert("meta:task-runs".to_string(), Instant::now());
    }
    let path = base_dir.join(".flownote").join("task-runs.json");
    check_expected(&path, &expected)?;
    atomic_write_file(&path, &content)?;
    let _ = app.emit("flownote://task-runs-changed", content.clone());
    Ok(content)
}

#[tauri::command]
fn list_custom_fonts(state: State<'_, AppState>) -> Result<Vec<CustomFontFile>, String> {
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let fonts_dir = base_dir.join("fonts");
    let mut list = Vec::new();
    for entry in fs::read_dir(fonts_dir)
        .map_err(|e| e.to_string())?
        .flatten()
    {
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
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let dir = &base_dir;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Civil date conversion from UNIX epoch seconds (Howard Hinnant algorithm, zero external crates).
fn civil_from_epoch_secs(secs: u64) -> (i64, u32, u32, u32, u32, u32) {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let hh = (rem / 3600) as u32;
    let mm = ((rem % 3600) / 60) as u32;
    let ss = (rem % 60) as u32;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let year = if m <= 2 { y + 1 } else { y };
    (year, m, d, hh, mm, ss)
}

fn utc_ymd() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Offset +8h for primary local-day naming consistency
    let (y, m, d, _, _, _) = civil_from_epoch_secs(secs + 8 * 3600);
    format!("{:04}-{:02}-{:02}", y, m, d)
}

fn utc_ymd_hms() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (y, m, d, hh, mm, ss) = civil_from_epoch_secs(secs + 8 * 3600);
    format!("{:04}-{:02}-{:02}_{:02}{:02}{:02}", y, m, d, hh, mm, ss)
}

fn is_valid_trash_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 96
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn prune_old_trash(base_dir: &Path) {
    let Ok(_guard)=DataLock::acquire(base_dir) else{return};
    let trash_dir = base_dir.join(".flownote").join("trash");
    let Ok(entries) = fs::read_dir(&trash_dir) else {
        return;
    };
    let cutoff = now_epoch_ms().saturating_sub(30 * 24 * 3600 * 1000);
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("json") {
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(item) = serde_json::from_str::<TrashItem>(&raw) {
                    if item.epoch_ms > 0 && item.epoch_ms < cutoff {
                        let _ = fs::remove_file(&path);
                        let _ = fs::remove_file(trash_dir.join(format!("{}.md", item.trash_key)));
                        let _ = fs::remove_file(
                            trash_dir.join(format!("{}.footprints", item.trash_key)),
                        );
                    }
                }
            }
        }
    }
}

#[tauri::command]
fn list_trash_items(state: State<'_, AppState>) -> Result<Vec<TrashItem>, String> {
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let trash_dir = base_dir.join(".flownote").join("trash");
    let mut items = Vec::new();
    for entry in fs::read_dir(&trash_dir)
        .map_err(|e| e.to_string())?
        .flatten()
    {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("json") {
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(item) = serde_json::from_str::<TrashItem>(&raw) {
                    if trash_dir.join(format!("{}.md", item.trash_key)).exists() {
                        items.push(item);
                    }
                }
            }
        }
    }
    items.sort_by(|a, b| b.epoch_ms.cmp(&a.epoch_ms));
    Ok(items)
}

#[tauri::command]
fn restore_trash_item(
    app: AppHandle,
    state: State<'_, AppState>,
    trash_key: String,
) -> Result<RestoredProjectInfo, String> {
    if !is_valid_trash_key(&trash_key) {
        return Err("Invalid trash key".to_string());
    }
    let base_dir = current_base_dir(&state);
    let _guard = DataLock::acquire(&base_dir)?;
    ensure_layout(&base_dir)?;
    let trash_dir = base_dir.join(".flownote").join("trash");
    let md_path = trash_dir.join(format!("{}.md", trash_key));
    let json_path = trash_dir.join(format!("{}.json", trash_key));
    let fp_path = trash_dir.join(format!("{}.footprints", trash_key));
    if !md_path.exists() {
        return Err("回收站中未找到该文件".to_string());
    }
    let content = fs::read_to_string(&md_path).map_err(|e| e.to_string())?;
    let meta = fs::read_to_string(&json_path)
        .ok()
        .and_then(|r| serde_json::from_str::<TrashItem>(&r).ok());
    let orig_id = meta
        .as_ref()
        .map(|m| m.id.clone())
        .unwrap_or_else(|| format!("proj_{}", now_epoch_ms()));
    let title = meta
        .as_ref()
        .map(|m| m.title.clone())
        .unwrap_or_else(|| orig_id.clone());

    let mut target_id = if is_valid_project_id(&orig_id) {
        orig_id
    } else {
        format!("proj_{}", now_epoch_ms())
    };
    let proj_dir = base_dir.join("projects");
    if proj_dir.join(format!("{}.md", target_id)).exists() {
        target_id = format!("proj_restored_{}", now_epoch_ms());
    }

    if let Ok(mut writes) = state.recent_self_writes.lock() {
        writes.insert(format!("proj:{}", target_id), Instant::now());
    }
    let normalized = format!("{}\n", content.trim_end());
    atomic_write_file(&proj_dir.join(format!("{}.md", target_id)), &normalized)?;

    // Merge saved footprints back into .flownote/footprints.json without overwriting other projects
    let mut restored_fp_json: Option<String> = None;
    if fp_path.exists() {
        if let Ok(fp_raw) = fs::read_to_string(&fp_path) {
            if let Some(merged) = merge_restored_project_footprints(&base_dir, &target_id, &fp_raw)?
            {
                restored_fp_json = Some(merged);
            }
        }
        let _ = fs::remove_file(&fp_path);
    }

    let _ = fs::remove_file(&md_path);
    let _ = fs::remove_file(&json_path);

    if let Some(merged_fp) = restored_fp_json {
        let _ = app.emit("flownote://footprints-changed", merged_fp);
    }
    let _ = app.emit(
        "flownote://project-changed",
        ProjectChangedPayload {
            id: target_id.clone(),
            content: normalized,
        },
    );
    Ok(RestoredProjectInfo {
        id: target_id,
        title,
    })
}

#[tauri::command]
fn purge_trash_item(state: State<'_, AppState>, trash_key: String) -> Result<(), String> {
    if !is_valid_trash_key(&trash_key) {
        return Err("Invalid trash key".to_string());
    }
    let base_dir = current_base_dir(&state);
    let _guard = DataLock::acquire(&base_dir)?;
    let trash_dir = base_dir.join(".flownote").join("trash");
    let _ = fs::remove_file(trash_dir.join(format!("{}.md", trash_key)));
    let _ = fs::remove_file(trash_dir.join(format!("{}.json", trash_key)));
    let _ = fs::remove_file(trash_dir.join(format!("{}.footprints", trash_key)));
    Ok(())
}

#[tauri::command]
fn empty_trash(state: State<'_, AppState>) -> Result<usize, String> {
    let base_dir = current_base_dir(&state);
    let _guard = DataLock::acquire(&base_dir)?;
    let trash_dir = base_dir.join(".flownote").join("trash");
    let mut removed = 0usize;
    if let Ok(entries) = fs::read_dir(&trash_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if path.extension().and_then(|e| e.to_str()) == Some("md") {
                    removed += 1;
                }
                let _ = fs::remove_file(&path);
            }
        }
    }
    Ok(removed)
}

fn copy_dir_files(src: &Path, dst: &Path, ext_filter: Option<&str>) -> usize {
    let Ok(entries) = fs::read_dir(src) else {
        return 0;
    };
    let _ = fs::create_dir_all(dst);
    let mut count = 0usize;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(ext) = ext_filter {
                if p.extension().and_then(|e| e.to_str()) != Some(ext) {
                    continue;
                }
            }
            if let Some(name) = p.file_name() {
                if fs::copy(&p, dst.join(name)).is_ok() {
                    count += 1;
                }
            }
        }
    }
    count
}

fn create_backup_snapshot(base_dir: &Path, manual: bool) -> Result<Option<BackupInfo>, String> {
    let _guard=DataLock::acquire(base_dir)?;
    ensure_layout(base_dir)?;
    let backups_root=base_dir.join(".flownote").join("backups");
    // Legacy snapshots never count as today's complete snapshot.
    let folder_name=if manual {format!("{}-{}",utc_ymd_hms(),data_lock::unique_token())}else{format!("{}-complete",utc_ymd())};
    let target=backups_root.join(&folder_name);
    if !manual&&target.join("manifest.json").exists(){return Ok(None)}
    let manifest=data_backup::create(base_dir,&backups_root,&folder_name)?;
    if !manifest.missing_references.is_empty(){
        return Err(format!("数据快照已保留，但发现 {} 条缺失附件引用，不能作为完整恢复点。",manifest.missing_references.len()))
    }
    Ok(Some(BackupInfo{name:folder_name,file_count:manifest.files.len(),path:target.to_string_lossy().to_string()}))
}

#[tauri::command]
async fn restore_latest_complete_backup(state:State<'_,AppState>)->Result<BackupInfo,String>{
    let base=current_base_dir(&state);
    let _guard=DataLock::acquire(&base)?;
    let backups=base.join(".flownote").join("backups");
    let mut snapshots:Vec<PathBuf>=fs::read_dir(&backups).map_err(|e|e.to_string())?.flatten().map(|e|e.path()).filter(|p|p.join("manifest.json").is_file()&&!p.file_name().unwrap_or_default().to_string_lossy().starts_with('.')).collect();
    snapshots.sort_by_key(|p|fs::metadata(p.join("manifest.json")).and_then(|m|m.modified()).ok());
    let mut chosen=None;let mut last_error=String::new();
    for snap in snapshots.iter().rev(){match data_backup::verify(&backups,snap){Ok(_)=>{chosen=Some(snap);break},Err(e)=>{if last_error.is_empty(){last_error=e}}}}
    let snap=chosen.ok_or_else(||format!("没有可完整恢复的快照：{}",last_error))?;
    let parent=base.parent().ok_or("数据目录没有可用的同级目录")?;
    let destination=parent.join(format!("FlowNote-恢复副本-{}",data_lock::unique_token()));
    let m=data_backup::restore(&backups,snap,&destination)?;
    Ok(BackupInfo{name:snap.file_name().unwrap_or_default().to_string_lossy().to_string(),file_count:m.files.len(),path:destination.to_string_lossy().to_string()})
}

#[tauri::command]
async fn create_backup_now(state: State<'_, AppState>) -> Result<BackupInfo, String> {
    let base_dir = current_base_dir(&state);
    create_backup_snapshot(&base_dir, true)?.ok_or_else(|| "创建备份失败".to_string())
}

#[tauri::command]
async fn ensure_daily_backup(state: State<'_, AppState>) -> Result<Option<BackupInfo>, String> {
    let base_dir = current_base_dir(&state);
    create_backup_snapshot(&base_dir, false)
}

#[tauri::command]
fn list_backups(state: State<'_, AppState>) -> Result<Vec<BackupInfo>, String> {
    let base_dir = current_base_dir(&state);
    let backups_root = base_dir.join(".flownote").join("backups");
    let _ = fs::create_dir_all(&backups_root);
    let mut list = Vec::new();
    for entry in fs::read_dir(&backups_root)
        .map_err(|e| e.to_string())?
        .flatten()
    {
        let path = entry.path();
        if path.is_dir() && !path.file_name().unwrap_or_default().to_string_lossy().starts_with('.') {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string();
            let mut count = 0usize;
            for sub in ["daily", "projects", ".flownote"] {
                if let Ok(rd) = fs::read_dir(path.join(sub)) {
                    count += rd.flatten().filter(|e| e.path().is_file()).count();
                }
            }
            if let Ok(manifest)=data_backup::read_manifest(&path){count=manifest.files.len();}
            list.push(BackupInfo {
                name,
                file_count: count,
                path: path.to_string_lossy().to_string(),
            });
        }
    }
    list.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(list)
}

#[tauri::command]
fn open_backups_dir(state: State<'_, AppState>) -> Result<(), String> {
    let base_dir = current_base_dir(&state);
    ensure_layout(&base_dir)?;
    let dir = base_dir.join(".flownote").join("backups");
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn pick_data_dir() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| -> Result<Option<String>, String> {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let ps_script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '选择 FlowNote 数据同步目录（如 OneDrive / 坚果云 / iCloud 文件夹）'
$dlg.ShowNewFolderButton = $true
if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dlg.SelectedPath
}
$owner.Dispose()
"#;
            let out = Command::new("powershell")
                .args([
                    "-STA",
                    "-NoProfile",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    ps_script,
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| e.to_string())?;
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return Ok(if text.is_empty() { None } else { Some(text) });
        }
        #[cfg(target_os = "macos")]
        {
            let out = Command::new("osascript")
                .args([
                    "-e",
                    r#"POSIX path of (choose folder with prompt "选择 FlowNote 数据同步目录")"#,
                ])
                .output()
                .map_err(|e| e.to_string())?;
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return Ok(if text.is_empty() { None } else { Some(text) });
        }
        #[cfg(target_os = "linux")]
        {
            let out = Command::new("zenity")
                .args([
                    "--file-selection",
                    "--directory",
                    "--title=选择 FlowNote 数据目录",
                ])
                .output();
            if let Ok(o) = out {
                let text = String::from_utf8_lossy(&o.stdout).trim().to_string();
                if !text.is_empty() {
                    return Ok(Some(text));
                }
            }
            Ok(None)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn copy_dir_recursive_safe(src: &Path, dst: &Path) -> Result<(), String> {
    if !src.exists() {
        return Ok(());
    }
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(src).map_err(|e| e.to_string())?.flatten() {
        let sp = entry.path();
        let dp = dst.join(entry.file_name());
        if sp.is_dir() {
            copy_dir_recursive_safe(&sp, &dp)?;
        } else if sp.is_file() {
            let _ = fs::copy(&sp, &dp);
        }
    }
    Ok(())
}

fn migrate_data_dir_contents(old_dir: &Path, new_dir: &Path) -> Result<(), String> {
    copy_dir_recursive_safe(&old_dir.join("daily"), &new_dir.join("daily"))?;
    copy_dir_recursive_safe(&old_dir.join("projects"), &new_dir.join("projects"))?;
    copy_dir_recursive_safe(&old_dir.join("assets"), &new_dir.join("assets"))?;
    copy_dir_recursive_safe(&old_dir.join("fonts"), &new_dir.join("fonts"))?;
    copy_dir_recursive_safe(&old_dir.join(".flownote/conflicts"), &new_dir.join(".flownote/conflicts"))?;
    copy_dir_recursive_safe(
        &old_dir.join(".flownote").join("trash"),
        &new_dir.join(".flownote").join("trash"),
    )?;
    copy_dir_recursive_safe(
        &old_dir.join(".flownote").join("backups"),
        &new_dir.join(".flownote").join("backups"),
    )?;
    for fname in [
        "footprints.json",
        "settings.json",
        "snippets.json",
        "inspiration-pool.json",
        "task-runs.json",
        "deletions.jsonl",
        "migrations.jsonl",
        "history.log",
    ] {
        let sf = old_dir.join(".flownote").join(fname);
        if sf.exists() {
            let _ = fs::copy(&sf, new_dir.join(".flownote").join(fname));
        }
    }
    Ok(())
}

#[tauri::command]
fn switch_data_dir(
    app: AppHandle,
    state: State<'_, AppState>,
    target_dir: String,
    mode: String,
) -> Result<String, String> {
    let trimmed = target_dir.trim();
    if trimmed.is_empty() {
        return Err("目标目录不能为空".to_string());
    }
    let old_dir = current_base_dir(&state);
    let new_dir = PathBuf::from(trimmed);
    if new_dir == old_dir {
        return Ok(new_dir.to_string_lossy().to_string());
    }
    ensure_layout(&new_dir)?;

    if mode == "migrate" {
        let (a,b)=if old_dir<new_dir{(&old_dir,&new_dir)}else{(&new_dir,&old_dir)};
        let _a=DataLock::acquire(a)?;let _b=DataLock::acquire(b)?;
        migrate_data_dir_contents(&old_dir, &new_dir)?;
    }

    save_bootstrap_data_dir(&new_dir)?;
    sync_bundled_mcp_to_data_dir(&new_dir);
    if let Ok(mut guard) = state.base_dir.lock() {
        *guard = new_dir.clone();
    }
    let _ = app.asset_protocol_scope().allow_directory(&new_dir, true);

    let next_gen = state.watcher_gen.fetch_add(1, Ordering::SeqCst) + 1;
    spawn_daily_file_watcher(
        app.clone(),
        new_dir.clone(),
        state.recent_self_writes.clone(),
        state.watcher_gen.clone(),
        next_gen,
    );

    let new_str = new_dir.to_string_lossy().to_string();
    let _ = app.emit("flownote://data-dir-changed", new_str.clone());
    Ok(new_str)
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

fn parse_semver(v: &str) -> (u32, u32, u32) {
    let cleaned = v.trim().trim_start_matches(['v', 'V']);
    let mut parts = cleaned.split('.').map(|p| {
        p.chars()
            .take_while(|c| c.is_ascii_digit())
            .collect::<String>()
            .parse::<u32>()
            .unwrap_or(0)
    });
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
async fn check_github_update() -> Result<UpdateCheckResult, String> {
    tauri::async_runtime::spawn_blocking(|| -> Result<UpdateCheckResult, String> {
        let current = env!("CARGO_PKG_VERSION").to_string();
        let api_url = "https://api.github.com/repos/Chen-jia-shu/FlowNote/releases/latest";
        let web_latest_url = "https://github.com/Chen-jia-shu/FlowNote/releases/latest";
        let ua = format!("FlowNote/{}", current);

        let fetch_url = |url: &str, accept: &str| -> Result<String, String> {
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                let tmp_dir = std::env::temp_dir().join("Timeflow-update-check");
                let _ = fs::create_dir_all(&tmp_dir);
                let req_id = now_epoch_ms();
                let resp_path = tmp_dir.join(format!("release_{}.json", req_id));
                let script_path = tmp_dir.join(format!("check_{}.ps1", req_id));

                // 1. Try Windows PowerShell (respects WinINET/system proxy + TLS 1.2/1.3)
                let ps_script = r#"
param($url, $ua, $accept, $respFile)
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 3072 -bor 12288 } catch { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }
$headers = @{
  'User-Agent' = $ua
  'Accept'     = $accept
}
$resp = Invoke-WebRequest -Uri $url -Headers $headers -UseBasicParsing -MaximumRedirection 5 -TimeoutSec 12
if ($resp.RawContentStream -and $resp.RawContentStream.Length -gt 0) {
  $resp.RawContentStream.Position = 0
  $ms = New-Object System.IO.MemoryStream
  $resp.RawContentStream.CopyTo($ms)
  [System.IO.File]::WriteAllBytes($respFile, $ms.ToArray())
} else {
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($respFile, $resp.Content, $utf8NoBom)
}
"#;
                let _ = fs::write(&script_path, ps_script);
                let ps_out = Command::new("powershell")
                    .args([
                        "-NoProfile",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-WindowStyle",
                        "Hidden",
                        "-File",
                        &script_path.to_string_lossy(),
                        url,
                        &ua,
                        accept,
                        &resp_path.to_string_lossy(),
                    ])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
                let _ = fs::remove_file(&script_path);
                if let Ok(out) = ps_out {
                    if out.status.success() {
                        if let Ok(content) = fs::read_to_string(&resp_path) {
                            let _ = fs::remove_file(&resp_path);
                            let clean = content.trim_start_matches('\u{feff}').trim().to_string();
                            if !clean.is_empty() {
                                return Ok(clean);
                            }
                        }
                    }
                }
                let _ = fs::remove_file(&resp_path);

                // 2. Fallback: Windows built-in curl.exe (handles TLS 1.3 & HTTP/SOCKS proxies natively)
                let curl_out = Command::new("curl.exe")
                    .args([
                        "-fsSL",
                        "--max-time",
                        "12",
                        "-H",
                        &format!("Accept: {}", accept),
                        "-H",
                        &format!("User-Agent: {}", ua),
                        url,
                    ])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
                if let Ok(out) = curl_out {
                    if out.status.success() {
                        let clean = String::from_utf8_lossy(&out.stdout)
                            .trim_start_matches('\u{feff}')
                            .trim()
                            .to_string();
                        if !clean.is_empty() {
                            return Ok(clean);
                        }
                    }
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(err);
                }
                Err("network request failed".to_string())
            }
            #[cfg(not(target_os = "windows"))]
            {
                let out = Command::new("curl")
                    .args([
                        "-fsSL",
                        "--max-time",
                        "12",
                        "-H",
                        &format!("Accept: {}", accept),
                        "-H",
                        &format!("User-Agent: {}", ua),
                        url,
                    ])
                    .output()
                    .map_err(|e| e.to_string())?;
                if !out.status.success() {
                    return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
                }
                Ok(String::from_utf8_lossy(&out.stdout)
                    .trim_start_matches('\u{feff}')
                    .trim()
                    .to_string())
            }
        };

        let build_default_assets = |tag: &str, ver: &str| -> Vec<ReleaseAssetInfo> {
            let base = format!(
                "https://github.com/Chen-jia-shu/FlowNote/releases/download/{}",
                tag
            );
            vec![
                ReleaseAssetInfo {
                    name: format!("FlowNote-Portable-win-x64-{}.zip", tag),
                    download_url: format!("{}/FlowNote-Portable-win-x64-{}.zip", base, tag),
                    size: 0,
                },
                ReleaseAssetInfo {
                    name: format!("FlowNote_{}_x64-setup.exe", ver),
                    download_url: format!("{}/FlowNote_{}_x64-setup.exe", base, ver),
                    size: 0,
                },
                ReleaseAssetInfo {
                    name: format!("FlowNote_{}_x64_en-US.msi", ver),
                    download_url: format!("{}/FlowNote_{}_x64_en-US.msi", base, ver),
                    size: 0,
                },
                ReleaseAssetInfo {
                    name: "SHA256SUMS.txt".to_string(),
                    download_url: format!("{}/SHA256SUMS.txt", base),
                    size: 0,
                },
            ]
        };

        // Try GitHub API first (rich release notes & asset sizes); if blocked or 403 rate-limited
        // (very common on shared VPN exit IPs), seamlessly fall back to github.com/releases/latest JSON (no rate limit!).
        let parsed_api = fetch_url(api_url, "application/vnd.github+json")
            .ok()
            .and_then(|txt| serde_json::from_str::<serde_json::Value>(&txt).ok())
            .filter(|v| v.get("tag_name").and_then(|t| t.as_str()).is_some());

        if let Some(parsed) = parsed_api {
            let tag = parsed
                .get("tag_name")
                .and_then(|v| v.as_str())
                .unwrap_or(&current)
                .to_string();
            let latest = tag.trim_start_matches(['v', 'V']).to_string();
            let release_url = parsed
                .get("html_url")
                .and_then(|v| v.as_str())
                .unwrap_or("https://github.com/Chen-jia-shu/FlowNote/releases")
                .to_string();
            let notes = parsed
                .get("body")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let published_at = parsed
                .get("published_at")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let mut assets = Vec::new();
            if let Some(arr) = parsed.get("assets").and_then(|v| v.as_array()) {
                for a in arr {
                    let name = a.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let url = a
                        .get("browser_download_url")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let size = a.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
                    if !name.is_empty() && !url.is_empty() {
                        assets.push(ReleaseAssetInfo {
                            name,
                            download_url: url,
                            size,
                        });
                    }
                }
            }
            if assets.is_empty() {
                assets = build_default_assets(&tag, &latest);
            }
            let has_update = parse_semver(&latest) > parse_semver(&current);
            return Ok(UpdateCheckResult {
                current_version: current,
                latest_version: latest,
                has_update,
                release_url,
                notes,
                published_at,
                assets,
            });
        }

        // Fallback: rate-limit-free github.com/releases/latest JSON endpoint
        let web_raw = fetch_url(web_latest_url, "application/json")
            .map_err(|e| {
                let brief = e.lines().next().unwrap_or("").trim();
                if brief.is_empty() {
                    "无法连接到 GitHub Release（可点击右侧打开发布页手动查看）".to_string()
                } else {
                    format!("无法连接到 GitHub Release（{}）", brief.chars().take(64).collect::<String>())
                }
            })?;
        let web_parsed: serde_json::Value =
            serde_json::from_str(&web_raw).map_err(|_| "解析更新信息失败".to_string())?;
        let tag = web_parsed
            .get("tag_name")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "解析最新版本号失败".to_string())?
            .to_string();
        let latest = tag.trim_start_matches(['v', 'V']).to_string();
        let release_url = format!(
            "https://github.com/Chen-jia-shu/FlowNote/releases/tag/{}",
            tag
        );
        let assets = build_default_assets(&tag, &latest);
        let has_update = parse_semver(&latest) > parse_semver(&current);
        Ok(UpdateCheckResult {
            current_version: current,
            latest_version: latest,
            has_update,
            release_url,
            notes: "已通过 GitHub Releases 直连检测到新版本，点击下方即可一键下载校验并覆盖升级。".to_string(),
            published_at: String::new(),
            assets,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn call_ai_chat_completion(
    base_url: String,
    api_key: String,
    model: String,
    system_prompt: String,
    user_prompt: String,
) -> Result<String, String> {
    let base = base_url.trim().trim_end_matches('/').to_string();
    let key = api_key.trim().to_string();
    let mdl = model.trim().to_string();
    if !(base.starts_with("https://") || base.starts_with("http://")) {
        return Err("API 地址必须以 https:// 或 http:// 开头".to_string());
    }
    let lower_base = base.to_ascii_lowercase();
    let is_local = lower_base.starts_with("http://localhost")
        || lower_base.starts_with("http://127.0.0.1")
        || lower_base.starts_with("http://[::1]")
        || lower_base.starts_with("https://localhost")
        || lower_base.starts_with("https://127.0.0.1");
    if key.is_empty() && !is_local {
        return Err("请先在「设置 → 接入 AI 助手」填写 API Key".to_string());
    }
    if mdl.is_empty() {
        return Err("请先填写模型名称（如 glm-4-flash / deepseek-chat / qwen2.5:7b）".to_string());
    }
    let endpoint = if base.ends_with("/chat/completions") {
        base
    } else {
        format!("{}/chat/completions", base)
    };
    let body_json = serde_json::json!({
        "model": mdl,
        "temperature": 0.45,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ]
    })
    .to_string();

    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let tmp_dir = std::env::temp_dir().join("Timeflow-ai");
        let _ = fs::create_dir_all(&tmp_dir);
        let req_id = now_epoch_ms();
        let body_path = tmp_dir.join(format!("req_{}.json", req_id));
        let resp_path = tmp_dir.join(format!("resp_{}.json", req_id));
        fs::write(&body_path, body_json.as_bytes()).map_err(|e| e.to_string())?;

        let raw_resp: Result<String, String> = {
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                let ps_script = r#"
param($url, $apiKey, $bodyFile, $respFile)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 3072 -bor 12288 } catch { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }
$headers = @{
  'Content-Type' = 'application/json; charset=utf-8'
}
if ($apiKey -and $apiKey.Trim().Length -gt 0) {
  $headers['Authorization'] = "Bearer $apiKey"
}
$bodyBytes = [System.IO.File]::ReadAllBytes($bodyFile)
try {
  $resp = Invoke-WebRequest -Uri $url -Method Post -Headers $headers -Body $bodyBytes -UseBasicParsing -TimeoutSec 90
  if ($resp.RawContentStream -and $resp.RawContentStream.Length -gt 0) {
    $resp.RawContentStream.Position = 0
    $ms = New-Object System.IO.MemoryStream
    $resp.RawContentStream.CopyTo($ms)
    [System.IO.File]::WriteAllBytes($respFile, $ms.ToArray())
  } else {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($respFile, $resp.Content, $utf8NoBom)
  }
} catch {
  $psErr = $_.Exception.Message
  $curlArgs = @('-fsSL', '--max-time', '90', '-X', 'POST', '-H', 'Content-Type: application/json; charset=utf-8')
  if ($apiKey -and $apiKey.Trim().Length -gt 0) {
    $curlArgs += @('-H', "Authorization: Bearer $apiKey")
  }
  $curlArgs += @('--data-binary', "@$bodyFile", '-o', $respFile, $url)
  & curl.exe @curlArgs
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $respFile)) {
    throw $psErr
  }
}
"#;
                let script_path = tmp_dir.join(format!("call_{}.ps1", req_id));
                fs::write(&script_path, ps_script).map_err(|e| e.to_string())?;
                let out = Command::new("powershell")
                    .args([
                        "-NoProfile",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-WindowStyle",
                        "Hidden",
                        "-File",
                        &script_path.to_string_lossy(),
                        &endpoint,
                        &key,
                        &body_path.to_string_lossy(),
                        &resp_path.to_string_lossy(),
                    ])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output()
                    .map_err(|e| e.to_string())?;
                let _ = fs::remove_file(&script_path);
                if !out.status.success() {
                    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    Err(format!(
                        "AI 接口调用失败：{}",
                        if stderr.is_empty() { "请检查 Base URL、API Key 与模型名" } else { &stderr }
                    ))
                } else {
                    fs::read_to_string(&resp_path).map_err(|e| e.to_string())
                }
            }
            #[cfg(not(target_os = "windows"))]
            {
                let mut args: Vec<String> = vec![
                    "-fsSL".into(),
                    "--max-time".into(),
                    "90".into(),
                    "-X".into(),
                    "POST".into(),
                    "-H".into(),
                    "Content-Type: application/json".into(),
                ];
                if !key.is_empty() {
                    args.push("-H".into());
                    args.push(format!("Authorization: Bearer {}", key));
                }
                args.push("--data-binary".into());
                args.push(format!("@{}", body_path.to_string_lossy()));
                args.push(endpoint.clone());
                let out = Command::new("curl")
                    .args(&args)
                    .output()
                    .map_err(|e| e.to_string())?;
                if !out.status.success() {
                    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    Err(format!(
                        "AI 接口调用失败：{}",
                        if stderr.is_empty() { "请检查 Base URL、API Key 与模型名" } else { &stderr }
                    ))
                } else {
                    Ok(String::from_utf8_lossy(&out.stdout).to_string())
                }
            }
        };

        let _ = fs::remove_file(&body_path);
        let _ = fs::remove_file(&resp_path);

        let text = raw_resp?;
        let clean_text = text.trim_start_matches('\u{feff}').trim();
        let parsed: serde_json::Value =
            serde_json::from_str(clean_text).map_err(|_| "AI 返回内容格式异常".to_string())?;
        if let Some(err_msg) = parsed
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
        {
            return Err(format!("AI 接口报错：{}", err_msg));
        }
        let content = parsed
            .get("choices")
            .and_then(|c| c.get(0))
            .and_then(|c| c.get("message"))
            .and_then(|m| m.get("content"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "AI 未返回有效周报内容".to_string())?;
        Ok(content)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let u = url.trim();
    if !(u.starts_with("https://") || u.starts_with("http://")) {
        return Err("仅允许打开 http(s) 链接".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("cmd")
            .args(["/C", "start", "", u])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(u)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(u)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn is_allowed_release_url(url: &str) -> bool {
    let u = url.trim();
    u.starts_with("https://github.com/Chen-jia-shu/FlowNote/")
        || u.starts_with("https://github.com/Chen-jia-shu/Timeflow/")
        || u.starts_with("https://objects.githubusercontent.com/")
        || u.starts_with("https://release-assets.githubusercontent.com/")
}

/// Self-contained FIPS 180-4 streaming SHA-256 implementation (zero external crates,
/// zero PowerShell module dependencies).
struct Sha256Hasher {
    state: [u32; 8],
    buffer: [u8; 64],
    buf_len: usize,
    total_len: u64,
}

impl Sha256Hasher {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];

    fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
                0x1f83d9ab, 0x5be0cd19,
            ],
            buffer: [0u8; 64],
            buf_len: 0,
            total_len: 0,
        }
    }

    fn compress(state: &mut [u32; 8], block: &[u8; 64]) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            let j = i * 4;
            w[i] = u32::from_be_bytes([block[j], block[j + 1], block[j + 2], block[j + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(Self::K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    fn update(&mut self, mut data: &[u8]) {
        self.total_len = self.total_len.wrapping_add(data.len() as u64);
        if self.buf_len > 0 {
            let need = 64 - self.buf_len;
            if data.len() < need {
                self.buffer[self.buf_len..self.buf_len + data.len()].copy_from_slice(data);
                self.buf_len += data.len();
                return;
            }
            self.buffer[self.buf_len..64].copy_from_slice(&data[..need]);
            let block = self.buffer;
            Self::compress(&mut self.state, &block);
            self.buf_len = 0;
            data = &data[need..];
        }
        while data.len() >= 64 {
            let mut block = [0u8; 64];
            block.copy_from_slice(&data[..64]);
            Self::compress(&mut self.state, &block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buffer[..data.len()].copy_from_slice(data);
            self.buf_len = data.len();
        }
    }

    fn finalize_hex(mut self) -> String {
        let bit_len = self.total_len.wrapping_mul(8);
        self.buffer[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            for b in &mut self.buffer[self.buf_len..64] {
                *b = 0;
            }
            let block = self.buffer;
            Self::compress(&mut self.state, &block);
            self.buf_len = 0;
        }
        for b in &mut self.buffer[self.buf_len..56] {
            *b = 0;
        }
        self.buffer[56..64].copy_from_slice(&bit_len.to_be_bytes());
        let block = self.buffer;
        Self::compress(&mut self.state, &block);

        let mut hex = String::with_capacity(64);
        for word in self.state {
            hex.push_str(&format!("{:08x}", word));
        }
        hex
    }
}

#[cfg(test)]
fn sha256_bytes(data: &[u8]) -> String {
    let mut h = Sha256Hasher::new();
    h.update(data);
    h.finalize_hex()
}

fn sha256_file_hex(path: &Path) -> Result<String, String> {
    use std::io::Read;
    let file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut reader = std::io::BufReader::with_capacity(64 * 1024, file);
    let mut hasher = Sha256Hasher::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize_hex())
}

fn find_expected_sha256(sums_text: &str, asset_name: &str) -> Option<String> {
    let cleaned = sums_text.trim_start_matches('\u{feff}');
    for raw_line in cleaned.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let Some(ws_idx) = line.find(|c: char| c.is_ascii_whitespace()) else {
            continue;
        };
        let hash_part = &line[..ws_idx];
        if hash_part.len() != 64 || !hash_part.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        let name_part = line[ws_idx..].trim().trim_start_matches('*').trim();
        if name_part == asset_name {
            return Some(hash_part.to_ascii_lowercase());
        }
    }
    None
}

/// Downloads the latest GitHub Release asset, verifies SHA256 against SHA256SUMS.txt natively in Rust,
/// overwrites the existing executable in-place (Portable ZIP direct swap OR NSIS silent overwrite),
/// and relaunches the newly updated FlowNote automatically.
#[tauri::command]
async fn download_and_install_update(
    app: AppHandle,
    portable_url: Option<String>,
    portable_name: Option<String>,
    installer_url: Option<String>,
    installer_name: Option<String>,
    sums_url: Option<String>,
) -> Result<(), String> {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (
            app,
            portable_url,
            portable_name,
            installer_url,
            installer_name,
            sums_url,
        );
        return Err("自动覆盖更新目前仅支持 Windows 桌面端".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x00000200;

        let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let current_dir = current_exe
            .parent()
            .ok_or_else(|| "无法定位当前程序目录".to_string())?
            .to_path_buf();
        let current_exe_name = current_exe
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("FlowNote.exe")
            .to_string();
        let is_nsis_installed = current_dir.join("uninstall.exe").exists();

        // Pick Portable in-place replacement unless installed via NSIS (or fallback to whichever asset exists)
        let (use_portable, dl_url, dl_name) = if !is_nsis_installed {
            if let (Some(u), Some(n)) = (portable_url.clone(), portable_name.clone()) {
                (true, u, n)
            } else if let (Some(u), Some(n)) = (installer_url.clone(), installer_name.clone()) {
                (false, u, n)
            } else {
                return Err("该版本缺少可下载的更新包".to_string());
            }
        } else if let (Some(u), Some(n)) = (installer_url.clone(), installer_name.clone()) {
            (false, u, n)
        } else if let (Some(u), Some(n)) = (portable_url.clone(), portable_name.clone()) {
            (true, u, n)
        } else {
            return Err("该版本缺少可下载的更新包".to_string());
        };

        if !is_allowed_release_url(&dl_url) {
            return Err("更新包下载地址不受信任".to_string());
        }
        if let Some(ref su) = sums_url {
            if !is_allowed_release_url(su) {
                return Err("校验文件地址不受信任".to_string());
            }
        }

        let app_for_dl = app.clone();
        let dl_url_c = dl_url.clone();
        let dl_name_c = dl_name.clone();
        let sums_url_c = sums_url.clone();

        let (stage_dir, downloaded_file) = tauri::async_runtime::spawn_blocking(
            move || -> Result<(PathBuf, PathBuf), String> {
                let emit_p = |stage: &str, msg: &str| {
                    let _ = app_for_dl.emit(
                        "flownote://update-progress",
                        UpdateProgressPayload {
                            stage: stage.to_string(),
                            message: msg.to_string(),
                        },
                    );
                };

                let stage_dir = std::env::temp_dir().join("FlowNote-update");
                let _ = fs::remove_dir_all(&stage_dir);
                fs::create_dir_all(&stage_dir).map_err(|e| e.to_string())?;

                let safe_name: String = dl_name_c
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
                    .collect();
                let downloaded_file = stage_dir.join(&safe_name);

                emit_p("downloading", &format!("正在下载 {}…", safe_name));
                let ps_dl = r#"
param($url, $outFile)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 3072 -bor 12288 } catch { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }
try {
  Invoke-WebRequest -Uri $url -OutFile $outFile -UseBasicParsing -MaximumRedirection 5 -TimeoutSec 180
} catch {
  $psMsg = $_.Exception.Message
  & curl.exe -fsSL --max-time 180 -o $outFile $url
  if ($LASTEXITCODE -ne 0) {
    [Console]::Error.WriteLine($psMsg)
    exit 1
  }
}
try { [System.IO.File]::Delete("$outFile`:Zone.Identifier") } catch {}
Unblock-File -Path $outFile -ErrorAction SilentlyContinue
"#;
                let dl_script = stage_dir.join("dl.ps1");
                fs::write(&dl_script, ps_dl).map_err(|e| e.to_string())?;
                let dl_out = Command::new("powershell")
                    .args([
                        "-NoProfile",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-WindowStyle",
                        "Hidden",
                        "-File",
                        &dl_script.to_string_lossy(),
                        &dl_url_c,
                        &downloaded_file.to_string_lossy(),
                    ])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output()
                    .map_err(|e| e.to_string())?;
                if !dl_out.status.success() || !downloaded_file.exists() {
                    let raw_err = String::from_utf8_lossy(&dl_out.stderr);
                    let brief = raw_err
                        .lines()
                        .map(|l| l.trim())
                        .find(|l| !l.is_empty())
                        .unwrap_or("请检查网络或点击右侧打开发布页手动下载");
                    return Err(format!("下载失败：{}", brief.chars().take(120).collect::<String>()));
                }

                // Verify SHA256 natively in Rust (zero PowerShell Get-FileHash module dependency)
                if let Some(su) = sums_url_c {
                    emit_p("verifying", "正在校验 SHA256 完整性…");
                    let sums_file = stage_dir.join("SHA256SUMS.txt");
                    let sums_dl = Command::new("powershell")
                        .args([
                            "-NoProfile",
                            "-ExecutionPolicy",
                            "Bypass",
                            "-WindowStyle",
                            "Hidden",
                            "-File",
                            &dl_script.to_string_lossy(),
                            &su,
                            &sums_file.to_string_lossy(),
                        ])
                        .creation_flags(CREATE_NO_WINDOW)
                        .output()
                        .map_err(|e| e.to_string())?;
                    if !sums_dl.status.success() || !sums_file.exists() {
                        return Err(
                            "下载校验清单 SHA256SUMS.txt 失败，请检查网络或点击右侧打开发布页手动下载"
                                .to_string(),
                        );
                    }
                    let sums_raw = fs::read_to_string(&sums_file)
                        .map_err(|e| format!("读取校验清单 SHA256SUMS.txt 失败：{}", e))?;
                    let expected = find_expected_sha256(&sums_raw, &safe_name).ok_or_else(|| {
                        format!("校验清单中未找到 {} 的 SHA256 记录，已中止更新", safe_name)
                    })?;
                    let actual = sha256_file_hex(&downloaded_file)
                        .map_err(|e| format!("计算更新包 SHA256 失败：{}", e))?;
                    if actual != expected {
                        return Err(format!(
                            "文件 SHA256 校验未通过（期望 {}…，实际 {}…），已中止更新",
                            &expected[..12],
                            &actual[..12]
                        ));
                    }
                }

                if use_portable {
                    emit_p("installing", "正在解压新版本准备替换…");
                    let extract_dir = stage_dir.join("extracted");
                    // 3-tier extraction: .NET ZipFile (no PSModulePath dependency) -> tar.exe -> Expand-Archive
                    let ps_unzip = r#"
param($zipPath, $destDir)
$ErrorActionPreference = 'Stop'
if (Test-Path $destDir) { Remove-Item -Path $destDir -Recurse -Force -ErrorAction SilentlyContinue }
$extracted = $false
try {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $destDir)
  $extracted = $true
} catch {
  $dotnetErr = $_.Exception.Message
}
if (-not $extracted) {
  New-Item -ItemType Directory -Force -Path $destDir | Out-Null
  & tar.exe -xf $zipPath -C $destDir
  if ($LASTEXITCODE -eq 0) {
    $extracted = $true
  }
}
if (-not $extracted) {
  Expand-Archive -Path $zipPath -DestinationPath $destDir -Force
  $extracted = $true
}
Get-ChildItem -Path $destDir -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object {
  try { [System.IO.File]::Delete("$($_.FullName)`:Zone.Identifier") } catch {}
}
Get-ChildItem -Path $destDir -Recurse -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
"#;
                    let unzip_script = stage_dir.join("unzip.ps1");
                    fs::write(&unzip_script, ps_unzip).map_err(|e| e.to_string())?;
                    let uz = Command::new("powershell")
                        .args([
                            "-NoProfile",
                            "-ExecutionPolicy",
                            "Bypass",
                            "-WindowStyle",
                            "Hidden",
                            "-File",
                            &unzip_script.to_string_lossy(),
                            &downloaded_file.to_string_lossy(),
                            &extract_dir.to_string_lossy(),
                        ])
                        .creation_flags(CREATE_NO_WINDOW)
                        .output()
                        .map_err(|e| e.to_string())?;
                    if !uz.status.success() {
                        let raw_err = String::from_utf8_lossy(&uz.stderr);
                        let brief = raw_err
                            .lines()
                            .map(|l| l.trim())
                            .find(|l| !l.is_empty())
                            .unwrap_or("请点击右侧打开发布页手动下载解压");
                        return Err(format!(
                            "解压更新包失败：{}",
                            brief.chars().take(120).collect::<String>()
                        ));
                    }
                }

                Ok((stage_dir, downloaded_file))
            },
        )
        .await
        .map_err(|e| e.to_string())??;

        let _ = app.emit(
            "flownote://update-progress",
            UpdateProgressPayload {
                stage: "installing".to_string(),
                message: "即将替换本地文件并自动重启…".to_string(),
            },
        );

        let pid = std::process::id();
        let apply_script = stage_dir.join("apply_update.ps1");

        if use_portable {
            let ps_apply = r#"
param([int]$OldPid, [string]$ExtractDir, [string]$TargetDir, [string]$ExeName)
$ErrorActionPreference = 'SilentlyContinue'
$logFile = Join-Path (Split-Path -Parent $ExtractDir) 'apply.log'
function Log($m) {
  Add-Content -Path $logFile -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss.fff'), $m) -Encoding UTF8 -ErrorAction SilentlyContinue
}
Log "Start portable update: OldPid=$OldPid TargetDir=$TargetDir ExeName=$ExeName"
for ($i = 0; $i -lt 60; $i++) {
  if (-not (Get-Process -Id $OldPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 250
}
Start-Sleep -Milliseconds 500
Log "Old process exited (wait iterations=$i)"

$newExe = Join-Path $ExtractDir 'FlowNote.exe'
if (-not (Test-Path $newExe)) {
  $newExe = Join-Path $ExtractDir 'Timeflow.exe'
}
if (-not (Test-Path $newExe)) {
  $found = Get-ChildItem -Path $ExtractDir -Recurse -Filter 'FlowNote.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { $newExe = $found.FullName }
}
$targetExe = Join-Path $TargetDir $ExeName
$oldBackup = "$targetExe.old"
Remove-Item -Path $oldBackup -Force -ErrorAction SilentlyContinue

$replaced = $false
if (Test-Path $newExe) {
  for ($r = 0; $r -lt 25; $r++) {
    try {
      Copy-Item -Path $newExe -Destination $targetExe -Force -ErrorAction Stop
      $replaced = $true
      Log "Copied new exe directly on attempt $r"
      break
    } catch {
      try {
        if (Test-Path $targetExe) {
          Move-Item -Path $targetExe -Destination $oldBackup -Force -ErrorAction Stop
        }
        Copy-Item -Path $newExe -Destination $targetExe -Force -ErrorAction Stop
        $replaced = $true
        Log "Replaced exe via rename-swap on attempt $r"
        break
      } catch {
        Log "Attempt $r failed: $($_.Exception.Message)"
        Start-Sleep -Milliseconds 400
      }
    }
  }
} else {
  Log "ERROR: newExe not found in $ExtractDir"
}

foreach ($extra in @('WebView2Loader.dll', 'flownote-mcp.mjs', 'setup-codex-mcp.ps1')) {
  $srcExtra = Join-Path $ExtractDir $extra
  if (Test-Path $srcExtra) {
    $dstExtra = Join-Path $TargetDir $extra
    Copy-Item -Path $srcExtra -Destination $dstExtra -Force -ErrorAction SilentlyContinue
    Unblock-File -Path $dstExtra -ErrorAction SilentlyContinue
  }
}
Unblock-File -Path $targetExe -ErrorAction SilentlyContinue
Log "Relaunching $targetExe (replaced=$replaced)"
Start-Process -FilePath $targetExe -WorkingDirectory $TargetDir
"#;
            fs::write(&apply_script, ps_apply).map_err(|e| e.to_string())?;
            Command::new("powershell")
                .args([
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-WindowStyle",
                    "Hidden",
                    "-File",
                    &apply_script.to_string_lossy(),
                    &pid.to_string(),
                    &stage_dir.join("extracted").to_string_lossy(),
                    &current_dir.to_string_lossy(),
                    &current_exe_name,
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP)
                .spawn()
                .map_err(|e| e.to_string())?;
        } else {
            let ps_apply = r#"
param([int]$OldPid, [string]$InstallerPath, [string]$TargetExe)
$ErrorActionPreference = 'SilentlyContinue'
for ($i = 0; $i -lt 60; $i++) {
  if (-not (Get-Process -Id $OldPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 250
}
Start-Sleep -Milliseconds 500
$proc = Start-Process -FilePath $InstallerPath -ArgumentList '/S' -Wait -PassThru
Start-Sleep -Milliseconds 500
$candidates = @(
  (Join-Path $env:LOCALAPPDATA 'FlowNote\FlowNote.exe'),
  $TargetExe,
  (Join-Path $env:LOCALAPPDATA 'Timeflow\Timeflow.exe')
)
foreach ($cand in $candidates) {
  if ($cand -and (Test-Path $cand)) {
    Unblock-File -Path $cand -ErrorAction SilentlyContinue
    Start-Process -FilePath $cand
    break
  }
}
"#;
            fs::write(&apply_script, ps_apply).map_err(|e| e.to_string())?;
            Command::new("powershell")
                .args([
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-WindowStyle",
                    "Hidden",
                    "-File",
                    &apply_script.to_string_lossy(),
                    &pid.to_string(),
                    &downloaded_file.to_string_lossy(),
                    &current_exe.to_string_lossy(),
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP)
                .spawn()
                .map_err(|e| e.to_string())?;
        }

        // Close all windows cleanly and exit so the updater script replaces the exe & relaunches
        let app_exit = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(260));
            app_exit.exit(0);
        });
        Ok(())
    }
}

#[tauri::command]
fn set_always_on_top(
    app: AppHandle,
    caller: tauri::WebviewWindow,
    pinned: bool,
) -> Result<(), String> {
    if caller.label() == "main" {
        if let Some(win) = app.get_webview_window("main") {
            win.set_always_on_top(pinned).map_err(|e| e.to_string())?;
        }
        if let Some(app_win) = app.get_webview_window("appearance") {
            let _ = app_win.set_always_on_top(pinned);
        }
    } else {
        caller.set_always_on_top(pinned).map_err(|e| e.to_string())?;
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
    let _ = app.emit(
        "flownote://dock-state",
        DockStatePayload {
            docked_side,
            peeking,
        },
    );
}

fn emit_window_morph(app: &AppHandle, kind: &str) {
    let _ = app.emit("flownote://window-morph", kind.to_string());
}

#[derive(Clone, Copy)]
enum GlideCurve {
    EaseOutQuint,
    SpringOut,
}

fn eval_glide_curve(curve: GlideCurve, t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    match curve {
        GlideCurve::EaseOutQuint => 1.0 - (1.0 - t).powi(5),
        GlideCurve::SpringOut => {
            // Tactile damped spring (~3.4% subtle overshoot around t=0.58, exact 0 -> 1 endpoints)
            let raw = 1.0 - (-5.8 * t).exp() * (5.4 * t).cos();
            let raw_end = 1.0 - (-5.8_f64).exp() * 5.4_f64.cos();
            raw + t * (1.0 - raw_end)
        }
    }
}

fn set_window_bounds_atomic(win: &tauri::WebviewWindow, x: i32, y: i32, w: u32, h: u32) {
    #[cfg(target_os = "windows")]
    {
        if let Ok(hwnd) = win.hwnd() {
            const SWP_NOZORDER: u32 = 0x0004;
            const SWP_NOACTIVATE: u32 = 0x0010;
            unsafe {
                SetWindowPos(
                    hwnd.0 as isize,
                    0,
                    x,
                    y,
                    w.max(16) as i32,
                    h.max(16) as i32,
                    SWP_NOZORDER | SWP_NOACTIVATE,
                );
            }
            return;
        }
    }
    let _ = win.set_size(PhysicalSize::new(w, h));
    let _ = win.set_position(PhysicalPosition::new(x, y));
}

fn set_window_pos_fast(win: &tauri::WebviewWindow, x: i32, y: i32) {
    #[cfg(target_os = "windows")]
    {
        if let Ok(hwnd) = win.hwnd() {
            const SWP_NOSIZE: u32 = 0x0001;
            const SWP_NOZORDER: u32 = 0x0004;
            const SWP_NOACTIVATE: u32 = 0x0010;
            unsafe {
                SetWindowPos(
                    hwnd.0 as isize,
                    0,
                    x,
                    y,
                    0,
                    0,
                    SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
                );
            }
            return;
        }
    }
    let _ = win.set_position(PhysicalPosition::new(x, y));
}

/// Pure-position ~120Hz smooth/spring glide (SWP_NOSIZE avoids WebView2 DOM reflow jitter).
/// Immediately aborts if the window is minimized, maximized, hidden, or superseded.
fn glide_window_pos(
    win: tauri::WebviewWindow,
    anim_gen: Arc<AtomicU64>,
    my_gen: u64,
    from: (i32, i32),
    to: (i32, i32),
    duration_ms: u64,
    curve: GlideCurve,
    on_done: Option<Box<dyn FnOnce(&tauri::WebviewWindow) + Send>>,
) {
    std::thread::spawn(move || {
        let start = Instant::now();
        let total = Duration::from_millis(duration_ms.max(16));
        loop {
            if anim_gen.load(Ordering::SeqCst) != my_gen
                || win.is_minimized().unwrap_or(false)
                || win.is_maximized().unwrap_or(false)
                || !win.is_visible().unwrap_or(true)
            {
                return;
            }
            let elapsed = start.elapsed();
            let t = (elapsed.as_secs_f64() / total.as_secs_f64()).clamp(0.0, 1.0);
            let ease = eval_glide_curve(curve, t);
            let cur_x = (from.0 as f64 + (to.0 - from.0) as f64 * ease).round() as i32;
            let cur_y = (from.1 as f64 + (to.1 - from.1) as f64 * ease).round() as i32;
            set_window_pos_fast(&win, cur_x, cur_y);
            if t >= 1.0 {
                break;
            }
            std::thread::sleep(Duration::from_millis(8));
        }
        if anim_gen.load(Ordering::SeqCst) == my_gen
            && !win.is_minimized().unwrap_or(false)
            && !win.is_maximized().unwrap_or(false)
            && win.is_visible().unwrap_or(true)
        {
            if let Some(cb) = on_done {
                cb(&win);
            }
        }
    });
}

fn apply_dock_collapse(
    app: &AppHandle,
    dock_arc: &Arc<Mutex<DockRuntime>>,
    side: &str,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or("main window missing")?;
    if win.is_minimized().unwrap_or(false) || !win.is_visible().unwrap_or(true) {
        return Ok(());
    }
    if win.is_maximized().unwrap_or(false) {
        let _ = win.unmaximize();
    }
    let monitor = win
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
    let scale = monitor.scale_factor().max(1.0);
    let area = monitor.work_area();
    let wa_x = area.position.x;
    let wa_y = area.position.y;
    let wa_w = area.size.width as i32;
    let wa_h = area.size.height as i32;

    let cur_size = win.outer_size().map_err(|e| e.to_string())?;
    let cur_pos = win.outer_position().map_err(|e| e.to_string())?;
    // Never collapse if Windows just moved the window to iconic (-32000, -32000) sentinel coords
    if cur_pos.x <= -10000 || cur_pos.y <= -10000 || cur_size.width < 16 || cur_size.height < 16 {
        return Ok(());
    }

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
    dock.saw_user_drag = false;
    dock.last_is_maximized = false;
    dock.internal_move_until = Some(Instant::now() + Duration::from_millis(750));
    let anim_gen = dock.anim_gen.clone();
    let my_gen = anim_gen.fetch_add(1, Ordering::SeqCst) + 1;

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

    // Glide the full-size window smoothly off-edge first (zero DOM reflow!), then snap cleanly to slim handle
    let slide_off = if side == "top" {
        (
            cur_pos.x,
            wa_y - (cur_size.height as i32) + (strip_h as i32),
        )
    } else if side == "left" {
        (wa_x - (cur_size.width as i32) + (strip_w as i32), cur_pos.y)
    } else {
        (wa_x + wa_w - (strip_w as i32), cur_pos.y)
    };
    let side_owned = side.to_string();
    let app_clone = app.clone();
    drop(dock);

    if cur_size.width >= min_normal_w && cur_size.height >= min_normal_h {
        glide_window_pos(
            win,
            anim_gen,
            my_gen,
            (cur_pos.x, cur_pos.y),
            slide_off,
            175,
            GlideCurve::EaseOutQuint,
            Some(Box::new(move |w| {
                emit_dock_state(&app_clone, Some(side_owned), false);
                set_window_bounds_atomic(w, target_x, target_y, strip_w, strip_h);
            })),
        );
    } else {
        emit_dock_state(app, Some(side_owned), false);
        set_window_bounds_atomic(&win, target_x, target_y, strip_w, strip_h);
    }
    Ok(())
}

#[tauri::command]
fn dock_window_edge(
    app: AppHandle,
    state: State<'_, AppState>,
    side: String,
) -> Result<(), String> {
    apply_dock_collapse(&app, &state.dock, &side)
}

#[tauri::command]
fn peek_docked_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or("main window missing")?;
    if win.is_minimized().unwrap_or(false) || win.is_maximized().unwrap_or(false) {
        return Ok(());
    }
    let monitor = win
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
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

    let w = dock
        .saved_width
        .max((360.0 * scale) as u32)
        .min((wa_w as u32).saturating_sub(24));
    let h = dock
        .saved_height
        .max((420.0 * scale) as u32)
        .min((wa_h as u32).saturating_sub(24));

    dock.peeking = true;
    dock.peeking_since = Some(Instant::now());
    dock.pending_move_pos = None;
    dock.pending_move_at = None;
    dock.saw_user_drag = false;
    dock.internal_move_until = Some(Instant::now() + Duration::from_millis(750));
    let anim_gen = dock.anim_gen.clone();
    let my_gen = anim_gen.fetch_add(1, Ordering::SeqCst) + 1;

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

    // Start off-edge with final (w, h) set ONCE, then 120Hz spring-glide into view
    let peek_inset = (34.0 * scale) as i32;
    let start_pos = if side == "top" {
        (target_x, wa_y - (h as i32) + peek_inset)
    } else if side == "left" {
        (wa_x - (w as i32) + peek_inset, target_y)
    } else {
        (wa_x + wa_w - peek_inset, target_y)
    };

    drop(dock);
    emit_dock_state(&app, Some(side), true);
    emit_window_morph(&app, "peek");
    set_window_bounds_atomic(&win, start_pos.0, start_pos.1, w, h);
    let _ = win.set_focus();
    glide_window_pos(
        win,
        anim_gen,
        my_gen,
        start_pos,
        (target_x, target_y),
        220,
        GlideCurve::SpringOut,
        None,
    );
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

fn undock_window_core(
    app: &AppHandle,
    dock_arc: &Arc<Mutex<DockRuntime>>,
    comfortable_medium: bool,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or("main window missing")?;
    let _ = win.show();
    if win.is_minimized().unwrap_or(false) {
        let _ = win.unminimize();
    }
    if win.is_maximized().unwrap_or(false) {
        let _ = win.unmaximize();
    }
    let monitor = win
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
    let scale = monitor.scale_factor().max(1.0);
    let area = monitor.work_area();
    let wa_x = area.position.x;
    let wa_y = area.position.y;
    let wa_w = area.size.width as i32;
    let wa_h = area.size.height as i32;
    let cur_pos = win
        .outer_position()
        .unwrap_or(PhysicalPosition::new(wa_x, wa_y));

    let mut dock = dock_arc.lock().map_err(|_| "lock poisoned")?;
    let prev_side = dock.docked_side.clone();
    let max_w = (wa_w as u32).saturating_sub(48);
    let max_h = (wa_h as u32).saturating_sub(48);
    let (w, h) = if comfortable_medium {
        // Taskbar / tray wake from edge-dock: expand to a comfortable medium window (~620x680 logical px)
        let med_w = (620.0 * scale).round() as u32;
        let med_h = (680.0 * scale).round() as u32;
        let pref_w = if dock.saved_width >= (480.0 * scale) as u32
            && dock.saved_width <= (880.0 * scale) as u32
        {
            dock.saved_width
        } else {
            med_w
        };
        let pref_h = if dock.saved_height >= (540.0 * scale) as u32
            && dock.saved_height <= (860.0 * scale) as u32
        {
            dock.saved_height
        } else {
            med_h
        };
        (pref_w.min(max_w), pref_h.min(max_h))
    } else {
        (
            dock.saved_width.max((420.0 * scale) as u32).min(max_w),
            dock.saved_height.max((500.0 * scale) as u32).min(max_h),
        )
    };
    dock.docked_side = None;
    dock.peeking = false;
    dock.peeking_since = None;
    dock.pending_move_pos = None;
    dock.pending_move_at = None;
    dock.saw_user_drag = false;
    dock.was_minimized = false;
    dock.last_is_maximized = false;
    dock.internal_move_until = Some(Instant::now() + Duration::from_millis(750));
    let anim_gen = dock.anim_gen.clone();
    let my_gen = anim_gen.fetch_add(1, Ordering::SeqCst) + 1;

    let target_x = wa_x + (wa_w - (w as i32)) / 2;
    let target_y = wa_y + (wa_h - (h as i32)) / 2;
    // Tight, agile spring travel distance (capped at ~110 logical px so it feels crisp on wide monitors)
    let travel = (110.0 * scale).round() as i32;
    let safe_cur_y = if cur_pos.y > -10000 {
        cur_pos
            .y
            .clamp(wa_y + 12, (wa_y + wa_h - h as i32 - 12).max(wa_y + 12))
    } else {
        target_y
    };
    let start_pos = match prev_side.as_deref() {
        Some("right") => (
            (target_x + travel).min(wa_x + wa_w - (w as i32) - (8.0 * scale) as i32),
            safe_cur_y,
        ),
        Some("left") => (
            (target_x - travel).max(wa_x + (8.0 * scale) as i32),
            safe_cur_y,
        ),
        Some("top") => (
            target_x,
            (target_y - travel).max(wa_y + (8.0 * scale) as i32),
        ),
        _ => (target_x, target_y + (22.0 * scale).round() as i32),
    };
    drop(dock);

    emit_dock_state(app, None, false);
    emit_window_morph(app, "undock");
    set_window_bounds_atomic(&win, start_pos.0, start_pos.1, w, h);
    let _ = win.set_focus();
    glide_window_pos(
        win,
        anim_gen,
        my_gen,
        start_pos,
        (target_x, target_y),
        225,
        GlideCurve::SpringOut,
        None,
    );
    Ok(())
}

#[tauri::command]
fn undock_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    undock_window_core(&app, &state.dock, false)
}

fn position_appearance_window_for_main(app: &AppHandle, win: &tauri::WebviewWindow) {
    let Some(main_win) = app.get_webview_window("main") else {
        return;
    };
    let (Ok(main_pos), Ok(main_size), Ok(Some(monitor))) = (
        main_win.outer_position(),
        main_win.outer_size(),
        main_win.current_monitor(),
    ) else {
        return;
    };

    let scale = monitor.scale_factor().max(1.0);
    let area = monitor.work_area();
    let wa_x = area.position.x;
    let wa_y = area.position.y;
    let wa_w = area.size.width as i32;
    let wa_h = area.size.height as i32;
    let wa_right = wa_x + wa_w;
    let wa_bottom = wa_y + wa_h;

    let actual_size = win.outer_size().ok();
    let app_w = actual_size
        .map(|s| s.width as i32)
        .filter(|&w| w >= 200)
        .unwrap_or((344.0 * scale) as i32);
    let app_h = actual_size
        .map(|s| s.height as i32)
        .filter(|&h| h >= 260)
        .unwrap_or((576.0 * scale) as i32);

    let gap = (12.0 * scale) as i32;
    let header_offset = (46.0 * scale) as i32;

    let is_maximized = main_win.is_maximized().unwrap_or(false);
    let is_fullscreen = main_win.is_fullscreen().unwrap_or(false);

    // Clamp main window visible rect to its own monitor's work area (Windows maximized windows have -8px invisible borders)
    let main_left = main_pos.x.clamp(wa_x, wa_right);
    let main_top = main_pos.y.clamp(wa_y, wa_bottom);
    let main_right = (main_pos.x + main_size.width as i32).clamp(wa_x, wa_right);

    let right_x = main_right + gap;
    let left_x = main_left - app_w - gap;
    let fits_beside_right = !is_maximized && !is_fullscreen && (right_x + app_w <= wa_right);
    let fits_beside_left = !is_maximized && !is_fullscreen && (left_x >= wa_x);

    let (target_x, preferred_y) = if fits_beside_right {
        (right_x, main_top)
    } else if fits_beside_left {
        (left_x, main_top)
    } else {
        // Maximized / fullscreen / wide window: anchor cleanly inside FlowNote's top-right corner
        // right below the title/toolbar so it stays on FlowNote's own monitor and never covers window controls
        let inset_right = (14.0 * scale) as i32;
        let inside_x = (main_right - app_w - inset_right)
            .clamp(wa_x + gap, (wa_right - app_w - gap).max(wa_x + gap));
        (inside_x, main_top + header_offset)
    };

    let max_y = (wa_bottom - app_h - gap).max(wa_y + gap);
    let target_y = preferred_y.clamp(wa_y + gap, max_y);
    let _ = win.set_position(PhysicalPosition::new(target_x, target_y));
}

fn ensure_appearance_window(
    app: &AppHandle,
    initial_tab: Option<&str>,
) -> Result<(tauri::WebviewWindow, bool), String> {
    if let Some(existing) = app.get_webview_window("appearance") {
        return Ok((existing, false));
    }

    let url = match initial_tab {
        Some(tab) if matches!(tab, "header" | "bg" | "text" | "ai") => {
            format!("index.html?window=appearance&tab={}", tab)
        }
        _ => "index.html?window=appearance".to_string(),
    };

    let main_win_opt = app.get_webview_window("main");
    let main_pinned = main_win_opt
        .as_ref()
        .and_then(|w| w.is_always_on_top().ok())
        .unwrap_or(false);

    let builder = WebviewWindowBuilder::new(app, "appearance", WebviewUrl::App(url.into()))
        .title("FlowNote 设置")
        .inner_size(344.0, 576.0)
        .min_inner_size(292.0, 380.0)
        .resizable(true)
        .maximizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(main_pinned)
        .shadow(false)
        .skip_taskbar(true)
        .visible(false);

    let builder = if let Some(ref main_win) = main_win_opt {
        builder.parent(main_win).map_err(|e| e.to_string())?
    } else {
        builder
    };

    let win = builder.build().map_err(|e| e.to_string())?;
    position_appearance_window_for_main(app, &win);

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
    let main_pinned = app
        .get_webview_window("main")
        .and_then(|w| w.is_always_on_top().ok())
        .unwrap_or(false);
    let _ = win.set_always_on_top(main_pinned);
    // Always re-anchor to FlowNote's current monitor & geometry (fixes stale dual-monitor / fullscreen placement)
    position_appearance_window_for_main(&app, &win);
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

    let state = app.state::<AppState>();
    let base_dir = current_base_dir(&state);
    let proj_path = base_dir.join("projects").join(format!("{}.md", project_id));
    let is_topic = fs::read_to_string(&proj_path)
        .map(|s| s.contains("kind=topic"))
        .unwrap_or(false);

    let url = format!("index.html?window=project&id={}", project_id);
    let win = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .title(if is_topic {
            "FlowNote 课题独立窗"
        } else {
            "FlowNote 长任务便签"
        })
        .inner_size(if is_topic { 780.0 } else { 440.0 }, if is_topic { 620.0 } else { 580.0 })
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
async fn open_snippets_window(
    app: AppHandle,
    draft_text: Option<String>,
) -> Result<(), String> {
    let label = "snippets";
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        if let Some(txt) = draft_text.filter(|s| !s.trim().is_empty()) {
            let _ = app.emit("flownote://snippets-draft", txt);
        }
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(&app, label, WebviewUrl::App("index.html?window=snippets".into()))
        .title("FlowNote 常用片段与剪贴板")
        .inner_size(400.0, 560.0)
        .min_inner_size(320.0, 380.0)
        .resizable(true)
        .maximizable(true)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .shadow(false)
        .center()
        .build()
        .map_err(|e| e.to_string())?;

    let app_handle = app.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if let Some(w) = app_handle.get_webview_window("snippets") {
                let _ = w.hide();
            }
        }
        WindowEvent::Resized(_) => {
            if let Some(w) = app_handle.get_webview_window("snippets") {
                let maximized = w.is_maximized().unwrap_or(false);
                let _ = app_handle.emit(
                    "flownote://maximize-changed",
                    MaximizeChangedPayload {
                        label: "snippets".to_string(),
                        maximized,
                    },
                );
            }
        }
        _ => {}
    });

    let _ = win.show();
    let _ = win.set_focus();
    if let Some(txt) = draft_text.filter(|s| !s.trim().is_empty()) {
        let app_clone = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(320));
            let _ = app_clone.emit("flownote://snippets-draft", txt);
        });
    }
    Ok(())
}

#[tauri::command]
async fn close_snippets_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("snippets") {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
fn emit_insert_snippet_text(app: AppHandle, text: String) -> Result<(), String> {
    app.emit("flownote://insert-snippet-text", text)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_inspiration_window(
    app: AppHandle,
    draft_text: Option<String>,
) -> Result<(), String> {
    let label = "inspiration";
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        if let Some(txt) = draft_text.filter(|s| !s.trim().is_empty()) {
            let _ = app.emit("flownote://inspiration-draft", txt);
        }
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(&app, label, WebviewUrl::App("index.html?window=inspiration".into()))
        .title("FlowNote 灵感池 Inspiration Pool")
        .inner_size(430.0, 590.0)
        .min_inner_size(340.0, 400.0)
        .resizable(true)
        .maximizable(true)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .shadow(false)
        .center()
        .build()
        .map_err(|e| e.to_string())?;

    let app_handle = app.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if let Some(w) = app_handle.get_webview_window("inspiration") {
                let _ = w.hide();
            }
        }
        WindowEvent::Resized(_) => {
            if let Some(w) = app_handle.get_webview_window("inspiration") {
                let maximized = w.is_maximized().unwrap_or(false);
                let _ = app_handle.emit(
                    "flownote://maximize-changed",
                    MaximizeChangedPayload {
                        label: "inspiration".to_string(),
                        maximized,
                    },
                );
            }
        }
        _ => {}
    });

    let _ = win.show();
    let _ = win.set_focus();
    if let Some(txt) = draft_text.filter(|s| !s.trim().is_empty()) {
        let app_clone = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(320));
            let _ = app_clone.emit("flownote://inspiration-draft", txt);
        });
    }
    Ok(())
}

#[tauri::command]
async fn close_inspiration_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("inspiration") {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
fn emit_focus_project(app: AppHandle, project_id: String, line_id: Option<String>) -> Result<(), String> {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.unminimize();
        let _ = main_win.show();
        let _ = main_win.set_focus();
    }
    let payload = serde_json::json!({
        "projectId": project_id,
        "lineId": line_id
    });
    app.emit("flownote://focus-project", payload)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn toggle_maximize_window(
    app: AppHandle,
    caller: tauri::WebviewWindow,
    state: State<'_, AppState>,
    window_label: Option<String>,
) -> Result<bool, String> {
    let label = window_label.unwrap_or_else(|| caller.label().to_string());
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
                d.saw_user_drag = false;
                d.anim_gen.fetch_add(1, Ordering::SeqCst);
                d.internal_move_until = Some(Instant::now() + Duration::from_millis(550));
            }
            emit_dock_state(&app, None, false);
        }
    }

    let currently_max = win.is_maximized().unwrap_or(false);
    if label == "main" {
        if let Ok(mut d) = state.dock.lock() {
            d.pending_move_at = None;
            d.pending_move_pos = None;
            d.saw_user_drag = false;
            d.was_minimized = false;
            d.anim_gen.fetch_add(1, Ordering::SeqCst);
            d.internal_move_until = Some(Instant::now() + Duration::from_millis(550));
        }
    }
    let next_max = if currently_max {
        win.unmaximize().map_err(|e| e.to_string())?;
        false
    } else {
        win.maximize().map_err(|e| e.to_string())?;
        true
    };
    if label == "main" {
        if let Ok(mut d) = state.dock.lock() {
            d.last_is_maximized = next_max;
        }
        emit_window_morph(&app, if next_max { "maximize" } else { "float" });
    }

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
fn minimize_window(
    app: AppHandle,
    caller: tauri::WebviewWindow,
    state: State<'_, AppState>,
    window_label: Option<String>,
) -> Result<(), String> {
    let label = window_label.unwrap_or_else(|| caller.label().to_string());
    let Some(win) = app.get_webview_window(&label) else {
        return Err(format!("Window not found: {}", label));
    };
    if label == "main" {
        if let Ok(mut d) = state.dock.lock() {
            d.was_minimized = true;
            d.pending_move_at = None;
            d.pending_move_pos = None;
            d.saw_user_drag = false;
            d.anim_gen.fetch_add(1, Ordering::SeqCst);
        }
    }
    win.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
async fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    if let Ok(mut d) = state.dock.lock() {
        d.pending_move_at = None;
        d.pending_move_pos = None;
        d.saw_user_drag = false;
        d.anim_gen.fetch_add(1, Ordering::SeqCst);
        d.internal_move_until = Some(Instant::now() + Duration::from_millis(600));
    }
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
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &ps_script,
            ])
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
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 3072 -bor 12288 } catch { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }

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
        std::thread::sleep(Duration::from_millis(45));

        let candidate = {
            let Ok(mut dock) = dock_arc.lock() else {
                continue;
            };
            let Some(moved_at) = dock.pending_move_at else {
                continue;
            };
            if moved_at.elapsed() < Duration::from_millis(110) || is_left_mouse_down() {
                continue;
            }
            if dock.was_minimized
                || !dock.saw_user_drag
                || dock
                    .internal_move_until
                    .map(|t| Instant::now() < t)
                    .unwrap_or(false)
            {
                dock.pending_move_at = None;
                dock.pending_move_pos = None;
                dock.saw_user_drag = false;
                continue;
            }
            let pos = dock.pending_move_pos.take();
            dock.pending_move_at = None;
            dock.saw_user_drag = false;
            (pos, dock.auto_fold, dock.docked_side.clone(), dock.peeking)
        };

        let (Some(pos), auto_fold, docked_side, peeking) = candidate else {
            continue;
        };
        if pos.x <= -10000 || pos.y <= -10000 {
            continue;
        }

        let Some(win) = app.get_webview_window("main") else {
            continue;
        };
        if win.is_minimized().unwrap_or(false)
            || win.is_maximized().unwrap_or(false)
            || !win.is_visible().unwrap_or(false)
        {
            continue;
        }
        let (Ok(Some(monitor)), Ok(size), Ok(live_pos)) = (
            win.current_monitor(),
            win.outer_size(),
            win.outer_position(),
        ) else {
            continue;
        };
        if size.width < 160 || size.height < 160 || live_pos.x <= -10000 || live_pos.y <= -10000 {
            continue;
        }

        let scale = monitor.scale_factor().max(1.0);
        let area = monitor.work_area();
        let wa_x = area.position.x;
        let wa_y = area.position.y;
        let wa_w = area.size.width as i32;
        let left_dist = live_pos.x - wa_x;
        let right_dist = (wa_x + wa_w) - (live_pos.x + size.width as i32);
        let top_dist = live_pos.y - wa_y;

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
                    d.saved_x = live_pos.x;
                    d.saved_y = live_pos.y;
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

fn spawn_daily_file_watcher(
    app: AppHandle,
    base_dir: PathBuf,
    _recent_writes: Arc<Mutex<HashMap<String, Instant>>>,
    watcher_gen: Arc<AtomicU64>,
    my_gen: u64,
) {
    let daily_dir = base_dir.join("daily");
    let proj_dir = base_dir.join("projects");
    let meta_dir = base_dir.join(".flownote");
    std::thread::spawn(move || {
        let (tx, rx) = std::sync::mpsc::channel();
        let Ok(mut watcher) = RecommendedWatcher::new(tx, Config::default()) else {
            return;
        };
        let _ = watcher.watch(&daily_dir, RecursiveMode::NonRecursive);
        let _ = watcher.watch(&proj_dir, RecursiveMode::NonRecursive);
        let _ = watcher.watch(&meta_dir, RecursiveMode::NonRecursive);
        let mut delivered:HashMap<PathBuf,Option<String>>=HashMap::new();
        for res in rx {
            if watcher_gen.load(Ordering::SeqCst) != my_gen {
                break;
            }
            if let Ok(Event { kind, paths, .. }) = res {
                if !matches!(
                    kind,
                    EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_)
                ) {
                    continue;
                }
                for path in paths {
                    let parent_name = path
                        .parent()
                        .and_then(|p| p.file_name())
                        .and_then(|s| s.to_str())
                        .unwrap_or("");
                    let file_name = path
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("");

                    // Suppress duplicate CONTENT, not a time window: another process may
                    // legitimately write the same document milliseconds after our commit.
                    let event=if parent_name==".flownote"{
                        match file_name{
                            "settings.json"=>Some("flownote://settings-file-changed"),
                            "snippets.json"=>Some("flownote://snippets-changed"),
                            "inspiration-pool.json"=>Some("flownote://inspiration-changed"),
                            "footprints.json"=>Some("flownote://footprints-changed"),
                            "task-runs.json"=>Some("flownote://task-runs-changed"),
                            _=>None
                        }
                    }else{None};
                    let stem=path.file_stem().and_then(|s|s.to_str()).unwrap_or("");
                    let day=parent_name=="daily"&&path.extension().and_then(|s|s.to_str())==Some("md")&&is_valid_date_name(stem);
                    let project=parent_name=="projects"&&path.extension().and_then(|s|s.to_str())==Some("md")&&is_valid_project_id(stem);
                    if event.is_none()&&!day&&!project{continue}
                    let content=match read_optional(&path){Ok(c)=>c,Err(_)=>continue};
                    if delivered.get(&path)==Some(&content){continue}
                    delivered.insert(path.clone(),content.clone());
                    if let Some(ev)=event{if let Some(s)=content{let _=app.emit(ev,s);}continue}
                    if day{
                        let _=app.emit("flownote://file-changed",FileChangedPayload{date:stem.to_string(),content:content.unwrap_or_default()});
                    }else if project{
                        if let Some(s)=content{let _=app.emit("flownote://project-changed",ProjectChangedPayload{id:stem.to_string(),content:s});}
                        else{let _=app.emit("flownote://project-deleted",stem.to_string());}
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
    let watcher_gen = Arc::new(AtomicU64::new(1));
    let shared_base_dir = Arc::new(Mutex::new(base_dir.clone()));

    // Background daily auto-backup + 30-day trash cleanup
    let maintenance_dir = base_dir.clone();
    std::thread::spawn(move || {
        prune_old_trash(&maintenance_dir);
        let _ = create_backup_snapshot(&maintenance_dir, false);
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState {
            base_dir: shared_base_dir,
            recent_self_writes: recent_self_writes.clone(),
            dock: dock.clone(),
            watcher_gen: watcher_gen.clone(),
        })
        .setup(move |app| {
            let handle = app.handle().clone();
            let _ = app.asset_protocol_scope().allow_directory(&base_dir, true);

            // 0. Sync bundled flownote-mcp.mjs into fixed <dataDir>/mcp/ so moving portable folder never breaks Codex MCP
            sync_bundled_mcp_to_data_dir(&base_dir);

            // 1. Start watching <dataDir>/daily/*.md & projects/*.md for Codex MCP & cloud-sync updates
            spawn_daily_file_watcher(
                handle.clone(),
                base_dir.clone(),
                recent_self_writes.clone(),
                watcher_gen.clone(),
                1,
            );

            // 2. Start edge-dock post-drag settler thread (left / right / top)
            spawn_edge_dock_settler(handle.clone(), dock.clone());

            // 3. Register System Tray icon
            let show_item =
                MenuItem::with_id(app, "show", "显示 / 聚焦 FlowNote", true, None::<&str>)?;
            let undock_item =
                MenuItem::with_id(app, "undock", "取消贴边并居中", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出 FlowNote", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &undock_item, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .tooltip("FlowNote - 置顶时间工作流 (Alt+Shift+N)")
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => {
                        let state = app.state::<AppState>();
                        let is_docked = state
                            .dock
                            .lock()
                            .map(|d| d.docked_side.is_some())
                            .unwrap_or(false);
                        if is_docked {
                            let _ = undock_window_core(app, &state.dock, true);
                        } else if let Some(w) = app.get_webview_window("main") {
                            if let Ok(mut d) = state.dock.lock() {
                                d.pending_move_at = None;
                                d.pending_move_pos = None;
                                d.saw_user_drag = false;
                                d.was_minimized = false;
                                d.internal_move_until =
                                    Some(Instant::now() + Duration::from_millis(550));
                            }
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                            emit_window_morph(app, "restore");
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
                        let state = app.state::<AppState>();
                        let is_docked_collapsed = state
                            .dock
                            .lock()
                            .map(|d| d.docked_side.is_some() && !d.peeking)
                            .unwrap_or(false);
                        if is_docked_collapsed {
                            let _ = undock_window_core(app, &state.dock, true);
                        } else if let Some(w) = app.get_webview_window("main") {
                            if w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false)
                            {
                                if let Ok(mut d) = state.dock.lock() {
                                    d.pending_move_at = None;
                                    d.pending_move_pos = None;
                                    d.saw_user_drag = false;
                                    d.anim_gen.fetch_add(1, Ordering::SeqCst);
                                    d.internal_move_until =
                                        Some(Instant::now() + Duration::from_millis(550));
                                }
                                if let Some(aw) = app.get_webview_window("appearance") {
                                    let _ = aw.hide();
                                    let _ = app.emit("flownote://appearance-visibility", false);
                                }
                                let _ = w.hide();
                            } else {
                                if let Ok(mut d) = state.dock.lock() {
                                    d.pending_move_at = None;
                                    d.pending_move_pos = None;
                                    d.saw_user_drag = false;
                                    d.was_minimized = false;
                                    d.internal_move_until =
                                        Some(Instant::now() + Duration::from_millis(550));
                                }
                                let _ = w.show();
                                let _ = w.unminimize();
                                let _ = w.set_focus();
                                emit_window_morph(app, "restore");
                            }
                        }
                    }
                })
                .build(app)?;

            // 4. Global shortcut Alt+Shift+N to toggle window visibility
            let shortcut = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyN);
            let _ = app
                .global_shortcut()
                .on_shortcut(shortcut, move |app, _sc, event| {
                    if event.state() == ShortcutState::Pressed {
                        let state = app.state::<AppState>();
                        let is_docked_collapsed = state
                            .dock
                            .lock()
                            .map(|d| d.docked_side.is_some() && !d.peeking)
                            .unwrap_or(false);
                        if is_docked_collapsed {
                            let _ = undock_window_core(app, &state.dock, true);
                        } else if let Some(w) = app.get_webview_window("main") {
                            if w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false)
                            {
                                if let Ok(mut d) = state.dock.lock() {
                                    d.pending_move_at = None;
                                    d.pending_move_pos = None;
                                    d.saw_user_drag = false;
                                    d.anim_gen.fetch_add(1, Ordering::SeqCst);
                                    d.internal_move_until =
                                        Some(Instant::now() + Duration::from_millis(550));
                                }
                                if let Some(aw) = app.get_webview_window("appearance") {
                                    let _ = aw.hide();
                                    let _ = app.emit("flownote://appearance-visibility", false);
                                }
                                let _ = w.hide();
                            } else {
                                if let Ok(mut d) = state.dock.lock() {
                                    d.pending_move_at = None;
                                    d.pending_move_pos = None;
                                    d.saw_user_drag = false;
                                    d.was_minimized = false;
                                    d.internal_move_until =
                                        Some(Instant::now() + Duration::from_millis(550));
                                }
                                let _ = w.show();
                                let _ = w.unminimize();
                                let _ = w.set_focus();
                                emit_window_morph(app, "restore");
                            }
                        }
                    }
                });

            // 5. Passively record genuine user drags & guard taskbar minimize/restore state transitions
            if let Some(main_win) = app.get_webview_window("main") {
                let dock_arc = dock.clone();
                let win_handle = handle.clone();
                main_win.on_window_event(move |event| match event {
                    WindowEvent::Moved(pos) => {
                        let is_sentinel = pos.x <= -10000 || pos.y <= -10000;
                        let is_non_drag_state = is_sentinel
                            || win_handle
                                .get_webview_window("main")
                                .map(|w| {
                                    w.is_minimized().unwrap_or(false)
                                        || w.is_maximized().unwrap_or(false)
                                        || !w.is_visible().unwrap_or(true)
                                })
                                .unwrap_or(true);

                        if let Ok(mut d) = dock_arc.lock() {
                            if is_non_drag_state {
                                d.pending_move_pos = None;
                                d.pending_move_at = None;
                                d.saw_user_drag = false;
                                if is_sentinel {
                                    d.was_minimized = true;
                                    d.anim_gen.fetch_add(1, Ordering::SeqCst);
                                    d.internal_move_until =
                                        Some(Instant::now() + Duration::from_millis(700));
                                }
                                return;
                            }
                            if d.was_minimized {
                                // Taskbar restore Moved arriving before Resized — ignore as OS move
                                d.pending_move_pos = None;
                                d.pending_move_at = None;
                                d.saw_user_drag = false;
                                d.internal_move_until =
                                    Some(Instant::now() + Duration::from_millis(550));
                                return;
                            }
                            if d.internal_move_until
                                .map(|t| Instant::now() < t)
                                .unwrap_or(false)
                            {
                                d.pending_move_pos = None;
                                d.pending_move_at = None;
                                d.saw_user_drag = false;
                                return;
                            }
                            let dragging_now = if cfg!(target_os = "windows") {
                                is_left_mouse_down()
                            } else {
                                true
                            };
                            if dragging_now {
                                d.saw_user_drag = true;
                            }
                            if d.saw_user_drag {
                                d.pending_move_pos = Some(*pos);
                                d.pending_move_at = Some(Instant::now());
                            }
                        }
                    }
                    WindowEvent::Resized(size) => {
                        let (is_min, is_max) = win_handle
                            .get_webview_window("main")
                            .map(|w| {
                                let min = size.width == 0
                                    || size.height == 0
                                    || w.is_minimized().unwrap_or(false);
                                let max = !min && w.is_maximized().unwrap_or(false);
                                (min, max)
                            })
                            .unwrap_or((size.width == 0 || size.height == 0, false));

                        if is_min {
                            if let Ok(mut d) = dock_arc.lock() {
                                d.was_minimized = true;
                                d.pending_move_pos = None;
                                d.pending_move_at = None;
                                d.saw_user_drag = false;
                                d.anim_gen.fetch_add(1, Ordering::SeqCst);
                                d.internal_move_until =
                                    Some(Instant::now() + Duration::from_millis(700));
                            }
                            // Do NOT emit maximize-changed: false while minimized (prevents UI flicker/layout thrash)
                            return;
                        }

                        let mut morph_kind: Option<&'static str> = None;
                        if let Ok(mut d) = dock_arc.lock() {
                            if d.was_minimized {
                                d.was_minimized = false;
                                d.pending_move_pos = None;
                                d.pending_move_at = None;
                                d.saw_user_drag = false;
                                d.internal_move_until =
                                    Some(Instant::now() + Duration::from_millis(550));
                                morph_kind = Some("restore");
                            } else if is_max != d.last_is_maximized {
                                d.pending_move_pos = None;
                                d.pending_move_at = None;
                                d.saw_user_drag = false;
                                d.internal_move_until =
                                    Some(Instant::now() + Duration::from_millis(450));
                                morph_kind = Some(if is_max { "maximize" } else { "float" });
                            }
                            d.last_is_maximized = is_max;
                            if !is_max
                                && d.docked_side.is_none()
                                && size.width > 240
                                && size.height > 240
                            {
                                d.saved_width = size.width;
                                d.saved_height = size.height;
                            }
                        }

                        let _ = win_handle.emit(
                            "flownote://maximize-changed",
                            MaximizeChangedPayload {
                                label: "main".to_string(),
                                maximized: is_max,
                            },
                        );
                        if let Some(kind) = morph_kind {
                            emit_window_morph(&win_handle, kind);
                        }
                    }
                    WindowEvent::Focused(true) => {
                        let win_ready = win_handle
                            .get_webview_window("main")
                            .map(|w| {
                                w.is_visible().unwrap_or(false)
                                    && !w.is_minimized().unwrap_or(false)
                                    && !w.is_maximized().unwrap_or(false)
                            })
                            .unwrap_or(false);
                        if !win_ready {
                            return;
                        }
                        let should_expand = dock_arc
                            .lock()
                            .map(|d| {
                                let in_internal = d
                                    .internal_move_until
                                    .map(|t| Instant::now() < t)
                                    .unwrap_or(false);
                                !in_internal
                                    && !d.was_minimized
                                    && d.docked_side.is_some()
                                    && !d.peeking
                            })
                            .unwrap_or(false);
                        if should_expand {
                            let _ = undock_window_core(&win_handle, &dock_arc, true);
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
            save_file_asset,
            import_file_asset_from_path,
            open_asset_file,
            reveal_asset_file,
            read_text_asset,
            load_all_notes,
            save_day_note,
            read_persistence_document,
            record_persistence_conflict,
            load_all_projects,
            save_project_file,
            delete_project_file,
            append_meta_log,
            load_settings,
            save_settings,
            load_footprints,
            save_footprints,
            load_snippets,
            save_snippets,
            load_inspiration_pool,
            save_inspiration_pool,
            load_task_runs,
            save_task_runs,
            list_custom_fonts,
            open_flownote_dir,
            pick_data_dir,
            switch_data_dir,
            list_trash_items,
            restore_trash_item,
            purge_trash_item,
            empty_trash,
            create_backup_now,
            restore_latest_complete_backup,
            ensure_daily_backup,
            list_backups,
            open_backups_dir,
            get_app_version,
            check_github_update,
            open_external_url,
            download_and_install_update,
            call_ai_chat_completion,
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
            open_snippets_window,
            close_snippets_window,
            emit_insert_snippet_text,
            open_inspiration_window,
            close_inspiration_window,
            emit_focus_project,
            toggle_maximize_window,
            minimize_window,
            hide_to_tray,
            send_windows_notification,
            detect_local_coordinates
        ])
        .run(tauri::generate_context!())
        .expect("error while running FlowNote");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "flownote_rust_test_{}_{}_{}",
            label,
            std::process::id(),
            now_epoch_ms()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(".flownote").join("trash")).unwrap();
        dir
    }

    #[test]
    fn trash_footprints_single_topic_delete_and_restore_roundtrip() {
        let base = make_temp_dir("single_topic");
        let fp_path = base.join(".flownote").join("footprints.json");
        let initial = serde_json::json!({
            "2026-12-09": {
                "topic_a": {
                    "projectId": "topic_a",
                    "projectTitle": "新建课题",
                    "items": {},
                    "noteUpdate": { "ts": "2026-12-09 10:15", "updatedAtMs": 1765246500000i64 }
                }
            }
        });
        fs::write(&fp_path, serde_json::to_string_pretty(&initial).unwrap()).unwrap();

        let (slice_opt, updated_opt) =
            extract_and_remove_project_footprints(&base, "topic_a", None);
        let slice = slice_opt.expect("topic_a slice must be captured");
        assert!(updated_opt.is_some());
        let after_del: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&fp_path).unwrap()).unwrap();
        assert_eq!(after_del, serde_json::json!({}));

        let merged_opt = merge_restored_project_footprints(&base, "topic_a", &slice)
            .expect("merge must succeed");
        assert!(merged_opt.is_some());
        let after_restore: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&fp_path).unwrap()).unwrap();
        assert_eq!(
            after_restore["2026-12-09"]["topic_a"]["noteUpdate"]["ts"],
            serde_json::json!("2026-12-09 10:15")
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn trash_footprints_multi_topic_restore_never_overwrites_other_topics() {
        let base = make_temp_dir("multi_topic");
        let fp_path = base.join(".flownote").join("footprints.json");
        let initial = serde_json::json!({
            "2026-12-09": {
                "topic_a": {
                    "projectId": "topic_a",
                    "projectTitle": "课题A",
                    "items": {},
                    "noteUpdate": { "ts": "2026-12-09 10:15", "updatedAtMs": 1765246500000i64 }
                },
                "topic_b": {
                    "projectId": "topic_b",
                    "projectTitle": "课题B",
                    "items": {},
                    "noteUpdate": { "ts": "2026-12-09 10:30", "updatedAtMs": 1765247400000i64 }
                }
            },
            "2026-12-07": {
                "topic_a": {
                    "projectId": "topic_a",
                    "projectTitle": "课题A",
                    "items": {
                        "ln_1": { "lineId": "ln_1", "state": "done", "ts": "2026-12-07 16:00" }
                    }
                }
            },
            "2026-12-08": {
                "topic_b": {
                    "projectId": "topic_b",
                    "projectTitle": "课题B",
                    "items": {},
                    "noteUpdate": { "ts": "2026-12-08 18:00", "updatedAtMs": 1765188000000i64 }
                }
            }
        });
        fs::write(&fp_path, serde_json::to_string_pretty(&initial).unwrap()).unwrap();

        // Delete topic_a -> topic_b must stay intact
        let (slice_opt, _) = extract_and_remove_project_footprints(&base, "topic_a", None);
        let slice = slice_opt.expect("topic_a slice must be captured");
        let after_del: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&fp_path).unwrap()).unwrap();
        assert!(after_del.get("2026-12-07").is_none());
        assert!(after_del["2026-12-09"].get("topic_a").is_none());
        assert_eq!(
            after_del["2026-12-09"]["topic_b"]["noteUpdate"]["ts"],
            serde_json::json!("2026-12-09 10:30")
        );

        // Concurrent edits while topic_a is in trash: topic_b updated + topic_c added
        let concurrent = serde_json::json!({
            "2026-12-09": {
                "topic_b": {
                    "projectId": "topic_b",
                    "projectTitle": "课题B",
                    "items": {},
                    "noteUpdate": { "ts": "2026-12-09 14:45", "updatedAtMs": 1765262700000i64 }
                },
                "topic_c": {
                    "projectId": "topic_c",
                    "projectTitle": "课题C",
                    "items": {},
                    "noteUpdate": { "ts": "2026-12-09 15:00", "updatedAtMs": 1765263600000i64 }
                }
            },
            "2026-12-08": {
                "topic_b": {
                    "projectId": "topic_b",
                    "projectTitle": "课题B",
                    "items": {},
                    "noteUpdate": { "ts": "2026-12-08 18:00", "updatedAtMs": 1765188000000i64 }
                }
            }
        });
        fs::write(&fp_path, serde_json::to_string_pretty(&concurrent).unwrap()).unwrap();

        // Restore topic_a -> merges without touching topic_b or topic_c
        merge_restored_project_footprints(&base, "topic_a", &slice).unwrap();
        let final_fp: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&fp_path).unwrap()).unwrap();
        assert_eq!(
            final_fp["2026-12-09"]["topic_a"]["noteUpdate"]["ts"],
            serde_json::json!("2026-12-09 10:15")
        );
        assert_eq!(
            final_fp["2026-12-07"]["topic_a"]["items"]["ln_1"]["state"],
            serde_json::json!("done")
        );
        assert_eq!(
            final_fp["2026-12-09"]["topic_b"]["noteUpdate"]["ts"],
            serde_json::json!("2026-12-09 14:45")
        );
        assert_eq!(
            final_fp["2026-12-09"]["topic_c"]["noteUpdate"]["ts"],
            serde_json::json!("2026-12-09 15:00")
        );
        assert_eq!(
            final_fp["2026-12-08"]["topic_b"]["noteUpdate"]["ts"],
            serde_json::json!("2026-12-08 18:00")
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn trash_footprints_collision_rename_and_unflushed_snapshot_fallback() {
        let base = make_temp_dir("rename_and_fallback");
        let fp_path = base.join(".flownote").join("footprints.json");
        // Disk footprints.json is still empty (e.g. inside 220ms debounce window),
        // while frontend supplies the live in-memory snapshot.
        fs::write(&fp_path, "{}").unwrap();
        let fallback = serde_json::json!({
            "2026-12-09": {
                "projectId": "topic_a",
                "projectTitle": "刚编辑的课题",
                "items": {},
                "noteUpdate": { "ts": "2026-12-09 16:20", "updatedAtMs": 1765268400000i64 }
            }
        })
        .to_string();

        let (slice_opt, _) =
            extract_and_remove_project_footprints(&base, "topic_a", Some(&fallback));
        let slice = slice_opt.expect("fallback snapshot must be saved into trash slice");

        // Restore under collision-renamed ID -> projectId inside entry must update cleanly
        merge_restored_project_footprints(&base, "proj_restored_999", &slice).unwrap();
        let final_fp: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&fp_path).unwrap()).unwrap();
        assert_eq!(
            final_fp["2026-12-09"]["proj_restored_999"]["projectId"],
            serde_json::json!("proj_restored_999")
        );
        assert_eq!(
            final_fp["2026-12-09"]["proj_restored_999"]["noteUpdate"]["ts"],
            serde_json::json!("2026-12-09 16:20")
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn sha256_matches_nist_vectors_and_streaming_file() {
        assert_eq!(
            sha256_bytes(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_bytes(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_bytes(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );

        // Stream a 1,000,000-byte file (15+ 64KB chunks) through sha256_file_hex
        let base = make_temp_dir("sha256_stream");
        let big_file = base.join("million_a.bin");
        fs::write(&big_file, vec![b'a'; 1_000_000]).unwrap();
        assert_eq!(
            sha256_file_hex(&big_file).unwrap(),
            "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn find_expected_sha256_parses_official_release_manifest() {
        let manifest = "\u{feff}657671cf4eb397b8444b8884ddf9d86b2b1f8477d98cec518ad91047665e5a7b  FlowNote_2.7.18_x64_en-US.msi\r\n\
5F2AC9AA2038C897E771FFAD1FC2C86B25AAB1B9D39978C69D9286A112618C23 *FlowNote_2.7.18_x64-setup.exe\r\n\
3d339f4cd89d077bff1f7b74a779d0994acedc944d18e9a8ae7b6a8cef5f6984  FlowNote-Portable-win-x64-v2.7.18.zip\r\n";

        assert_eq!(
            find_expected_sha256(manifest, "FlowNote-Portable-win-x64-v2.7.18.zip").as_deref(),
            Some("3d339f4cd89d077bff1f7b74a779d0994acedc944d18e9a8ae7b6a8cef5f6984")
        );
        assert_eq!(
            find_expected_sha256(manifest, "FlowNote_2.7.18_x64-setup.exe").as_deref(),
            Some("5f2ac9aa2038c897e771ffad1fc2c86b25aab1b9d39978c69d9286a112618c23")
        );
        assert_eq!(
            find_expected_sha256(manifest, "FlowNote_2.7.18_x64_en-US.msi").as_deref(),
            Some("657671cf4eb397b8444b8884ddf9d86b2b1f8477d98cec518ad91047665e5a7b")
        );
        assert_eq!(find_expected_sha256(manifest, "missing.zip"), None);
    }

    #[test]
    fn migrate_data_dir_contents_copies_notes_assets_trash_and_backups() {
        let old_dir = make_temp_dir("migrate_src");
        let new_dir = make_temp_dir("migrate_dst");
        ensure_layout(&old_dir).unwrap();
        ensure_layout(&new_dir).unwrap();

        fs::write(old_dir.join("daily").join("2026-12-09.md"), "- [x] 测试\n").unwrap();
        fs::write(old_dir.join("projects").join("p1.md"), "# 课题1\n").unwrap();
        fs::write(old_dir.join("assets").join("img_1.png"), b"PNGDATA").unwrap();
        fs::write(old_dir.join(".flownote").join("footprints.json"), r#"{"2026-12-09":{}}"#).unwrap();
        fs::write(old_dir.join(".flownote").join("settings.json"), r#"{"fontSize":15}"#).unwrap();
        fs::write(old_dir.join(".flownote").join("snippets.json"), r#"[{"id":"s1","content":"ssh host"}]"#).unwrap();
        fs::write(old_dir.join(".flownote").join("task-runs.json"), r#"{"schemaVersion":1,"byLine":{}}"#).unwrap();
        fs::write(old_dir.join(".flownote").join("trash").join("p2__1.md"), "# 回收课题\n").unwrap();
        fs::write(old_dir.join(".flownote").join("trash").join("p2__1.json"), r#"{"id":"p2"}"#).unwrap();
        fs::write(old_dir.join(".flownote").join("trash").join("p2__1.footprints"), r#"{"2026-12-09":{}}"#).unwrap();
        let snap_dir = old_dir.join(".flownote").join("backups").join("2026-12-09");
        fs::create_dir_all(&snap_dir).unwrap();
        fs::write(snap_dir.join("meta.json"), r#"{"ok":true}"#).unwrap();

        migrate_data_dir_contents(&old_dir, &new_dir).unwrap();

        assert!(new_dir.join("daily").join("2026-12-09.md").exists());
        assert!(new_dir.join("projects").join("p1.md").exists());
        assert!(new_dir.join("assets").join("img_1.png").exists());
        assert!(new_dir.join(".flownote").join("footprints.json").exists());
        assert!(new_dir.join(".flownote").join("settings.json").exists());
        assert!(new_dir.join(".flownote").join("snippets.json").exists());
        assert!(new_dir.join(".flownote").join("task-runs.json").exists());
        assert!(new_dir.join(".flownote").join("trash").join("p2__1.md").exists());
        assert!(new_dir.join(".flownote").join("trash").join("p2__1.footprints").exists());
        assert!(new_dir.join(".flownote").join("backups").join("2026-12-09").join("meta.json").exists());

        let _ = fs::remove_dir_all(&old_dir);
        let _ = fs::remove_dir_all(&new_dir);
    }

    #[test]
    fn attachment_filename_and_path_guards_block_traversal() {
        assert_eq!(sanitize_attachment_filename("sub/run:01?.py"), "run_01_.py");
        assert_eq!(sanitize_attachment_filename("..."), "attachment.bin");

        let base = make_temp_dir("asset_guard");
        ensure_layout(&base).unwrap();
        let files_dir = base.join("assets").join("files");
        fs::create_dir_all(&files_dir).unwrap();
        fs::write(files_dir.join("script.py"), "print(1)\n").unwrap();

        assert!(resolve_safe_asset_path(&base, "assets/files/script.py").is_ok());
        assert!(resolve_safe_asset_path(&base, "../secret.txt").is_err());
        assert!(resolve_safe_asset_path(&base, "assets/../../secret.txt").is_err());
        assert!(resolve_safe_asset_path(&base, "C:/Windows/win.ini").is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn day_note_canonical_empty_and_eol_roundtrip() {
        let base = make_temp_dir("day_persist");
        ensure_layout(&base).unwrap();

        // Blank day + empty save does NOT create a file and returns None.
        let empty = persist_day_note_inner(&base, "2026-12-28", "   \r\n", &None).unwrap();
        assert_eq!(empty, None);
        assert!(!base.join("daily").join("2026-12-28.md").exists());

        // Subsequent non-empty save with CRLF writes canonical LF + single trailing newline.
        let created = persist_day_note_inner(
            &base,
            "2026-12-28",
            "- [ ] 测试会议 <!-- id:l_1 -->\r\n   ",
            &None,
        )
        .unwrap();
        assert_eq!(created.as_deref(), Some("- [ ] 测试会议 <!-- id:l_1 -->\n"));
        assert_eq!(
            fs::read_to_string(base.join("daily").join("2026-12-28.md")).unwrap(),
            "- [ ] 测试会议 <!-- id:l_1 -->\n"
        );

        // Stale expected=None must be rejected once the file exists.
        assert!(persist_day_note_inner(&base, "2026-12-28", "- [ ] overwrite\n", &None)
            .unwrap_err()
            .contains("STALE_WRITE"));

        // Clearing existing day removes the file, logs deletion, and returns None.
        let cleared = persist_day_note_inner(&base, "2026-12-28", "", &created).unwrap();
        assert_eq!(cleared, None);
        assert!(!base.join("daily").join("2026-12-28.md").exists());

        // Retyping after clearing with expected=None succeeds cleanly.
        let recreated = persist_day_note_inner(&base, "2026-12-28", "- [ ] 重建\n", &None).unwrap();
        assert_eq!(recreated.as_deref(), Some("- [ ] 重建\n"));

        // External deletion: stale expected=Some(...) must NOT resurrect the file.
        fs::remove_file(base.join("daily").join("2026-12-28.md")).unwrap();
        assert!(persist_day_note_inner(&base, "2026-12-28", "- [ ] 误恢复\n", &recreated)
            .unwrap_err()
            .contains("STALE_WRITE"));
        assert!(!base.join("daily").join("2026-12-28.md").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(windows)]
    #[test]
    fn day_note_locked_source_delete_returns_error_and_does_not_log_deletion() {
        use std::os::windows::fs::OpenOptionsExt;
        let base = make_temp_dir("locked_day_source");
        ensure_layout(&base).unwrap();
        let date = "2026-12-29";
        let target = base.join("daily").join(format!("{}.md", date));
        let expected = persist_day_note_inner(&base, date, "- [ ] locked source", &None).unwrap();
        let journal = base.join(".flownote").join("deletions.jsonl");
        let before = read_optional(&journal).unwrap();
        // FILE_SHARE_READ permits the optimistic concurrency read, but denies
        // the Windows delete operation while this real file handle is open.
        let handle = fs::OpenOptions::new().read(true).share_mode(1).open(&target).unwrap();
        assert!(persist_day_note_inner(&base, date, "", &expected).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), expected.clone().unwrap());
        assert_eq!(read_optional(&journal).unwrap(), before);
        drop(handle);
        assert_eq!(persist_day_note_inner(&base, date, "", &expected).unwrap(), None);
        assert!(!target.exists());
        assert_eq!(fs::read_to_string(&journal).unwrap().lines().count(), 1);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn reusable_conflict_path_guard_restricts_to_conflicts_dir() {
        let base = make_temp_dir("conflict_guard");
        ensure_layout(&base).unwrap();
        let conflicts = base.join(".flownote").join("conflicts");
        fs::create_dir_all(&conflicts).unwrap();
        let valid = conflicts.join("c1.json");
        fs::write(&valid, "{}").unwrap();
        let outside = base.join("daily").join("2026-12-28.md");
        fs::write(&outside, "- [ ] keep\n").unwrap();

        assert_eq!(
            resolve_reusable_conflict_path(&base, valid.to_str().unwrap()),
            Some(valid.clone())
        );
        assert_eq!(
            resolve_reusable_conflict_path(&base, outside.to_str().unwrap()),
            None
        );
        assert_eq!(
            resolve_reusable_conflict_path(
                &base,
                conflicts.join("missing.json").to_str().unwrap()
            ),
            None
        );
        assert_eq!(
            resolve_reusable_conflict_path(
                &base,
                conflicts.join("../settings.json").to_str().unwrap()
            ),
            None
        );

        let _ = fs::remove_dir_all(&base);
    }
}


