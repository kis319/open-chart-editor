//! Open Chart Editor のアプリ本体。画面は Web（React）で作り、ファイルの読み書きだけをここで受け持つ。
//! 読み書きの対象は、利用者がファイル選択の画面で選んだ音源・フォルダと、その隣の譜面ファイル（.ocep）。

use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{Emitter, Manager};

const AUDIO_EXTENSIONS: [&str; 6] = ["wav", "mp3", "ogg", "m4a", "aac", "flac"];
/// フォルダを開いたときに読む深さと件数の上限（巨大なフォルダを選んだときに固まらないように）。
const MAX_DEPTH: usize = 8;
const MAX_ENTRIES: usize = 5000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderEntry {
    /// 選んだフォルダからの相対パス（区切りは /）。
    relative_path: String,
    /// 絶対パス。
    path: String,
    kind: &'static str,
}

fn entry_kind(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    if extension == "ocep" {
        Some("project")
    } else if AUDIO_EXTENSIONS.contains(&extension.as_str()) {
        Some("audio")
    } else {
        None
    }
}

fn walk(root: &Path, directory: &Path, depth: usize, entries: &mut Vec<FolderEntry>) -> Result<(), String> {
    if depth > MAX_DEPTH || entries.len() >= MAX_ENTRIES {
        return Ok(());
    }
    let mut children: Vec<PathBuf> = fs::read_dir(directory)
        .map_err(|error| format!("フォルダを読めません: {} ({error})", directory.display()))?
        .filter_map(|item| item.ok().map(|item| item.path()))
        .collect();
    children.sort();
    for child in children {
        let name = child.file_name().and_then(|name| name.to_str()).unwrap_or("");
        if name.starts_with('.') {
            continue;
        }
        if child.is_dir() {
            walk(root, &child, depth + 1, entries)?;
        } else if let Some(kind) = entry_kind(&child) {
            let relative = child.strip_prefix(root).unwrap_or(&child);
            entries.push(FolderEntry {
                relative_path: relative.to_string_lossy().replace('\\', "/"),
                path: child.to_string_lossy().into_owned(),
                kind,
            });
            if entries.len() >= MAX_ENTRIES {
                break;
            }
        }
    }
    Ok(())
}

/// フォルダの中の音源と譜面ファイルを一覧にする（サブフォルダも含む）。
#[tauri::command]
fn list_folder(path: String) -> Result<Vec<FolderEntry>, String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err(format!("フォルダが見つかりません: {path}"));
    }
    let mut entries = Vec::new();
    walk(&root, &root, 0, &mut entries)?;
    Ok(entries)
}

/// テキストファイルを読む。ファイルがなければ null を返す。
#[tauri::command]
fn read_text_file(path: String) -> Result<Option<String>, String> {
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("読み込めません: {path} ({error})")),
    }
}

/// 途中で落ちても元のファイルが壊れないよう、隣の一時ファイルに書いてから置き換える。
/// 一時ファイルは新しく作れた名前だけを使う（同じ名前の既存ファイルを切り詰めない）。
fn write_atomically(path: &str, contents: &[u8]) -> Result<(), String> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let target = PathBuf::from(path);
    let parent = target.parent().filter(|parent| !parent.as_os_str().is_empty()).map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
    fs::create_dir_all(&parent).map_err(|error| format!("フォルダを作れません: {} ({error})", parent.display()))?;
    let name = target.file_name().map(|name| name.to_string_lossy().into_owned()).ok_or_else(|| format!("ファイル名がありません: {path}"))?;
    let (temporary, mut file) = loop {
        let candidate = parent.join(format!(".{name}.{}-{}.tmp", std::process::id(), COUNTER.fetch_add(1, Ordering::Relaxed)));
        match fs::OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(file) => break (candidate, file),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("書き込めません: {path} ({error})")),
        }
    };
    let written = file.write_all(contents).and_then(|_| file.sync_all());
    drop(file);
    if let Err(error) = written {
        let _ = fs::remove_file(&temporary);
        return Err(format!("書き込めません: {path} ({error})"));
    }
    fs::rename(&temporary, &target).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("保存できません: {path} ({error})")
    })
}

/// テキストファイルを書く。
#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    write_atomically(&path, contents.as_bytes())
}

/// バイナリのファイル（MIDI など）を書く。
#[tauri::command]
fn write_binary_file(path: String, contents: Vec<u8>) -> Result<(), String> {
    write_atomically(&path, &contents)
}

/// 音源などのファイルをそのままのバイト列で返す（JSON に変換しないので大きな音源でも速い）。
#[tauri::command]
fn read_binary_file(path: String) -> Result<tauri::ipc::Response, String> {
    fs::read(&path)
        .map(tauri::ipc::Response::new)
        .map_err(|error| format!("読み込めません: {path} ({error})"))
}

#[tauri::command]
fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

/// ダブルクリックなどで開くよう頼まれた譜面ファイル。画面が受け取るまでここに置く
/// （起動直後は画面の準備がまだなので、知らせるだけでなく取りに来てもらう）。
#[derive(Default)]
struct OpenRequests(Mutex<Vec<String>>);

/// 起動の引数から、譜面ファイル（.ocep）だけを絶対パスにして取り出す。
fn project_paths(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .map(PathBuf::from)
        .filter(|path| path.extension().and_then(|extension| extension.to_str()).is_some_and(|extension| extension.eq_ignore_ascii_case("ocep")))
        .map(|path| if path.is_absolute() { path } else { cwd.join(path) })
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

fn request_open(app: &tauri::AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Ok(mut pending) = app.state::<OpenRequests>().0.lock() {
        pending.extend(paths);
    }
    let _ = app.emit("open-requested", ());
}

/// 開くよう頼まれた譜面ファイルを受け取る（受け取ったものは消す）。
#[tauri::command]
fn take_open_requests(state: tauri::State<OpenRequests>) -> Vec<String> {
    state.0.lock().map(|mut pending| std::mem::take(&mut *pending)).unwrap_or_default()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    // 2つ目を起動しようとしたら（開いているときに .ocep をダブルクリックしたら）、今のウィンドウでその譜面を開く。
    // 同じ譜面を2つのウィンドウで編集して上書きし合わないように。
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            request_open(app, project_paths(args.into_iter().skip(1), Path::new(&cwd)));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(OpenRequests::default())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            // Windows は、ダブルクリックした譜面ファイルが起動の引数で来る
            let cwd = std::env::current_dir().unwrap_or_default();
            request_open(app.handle(), project_paths(std::env::args().skip(1), &cwd));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_folder,
            read_text_file,
            write_text_file,
            write_binary_file,
            read_binary_file,
            path_exists,
            take_open_requests
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // Mac は、ダブルクリックした譜面ファイルがイベントで来る（起動中でも、起動のときでも）
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let paths = urls.into_iter().filter_map(|url| url.to_file_path().ok()).map(|path| path.to_string_lossy().into_owned());
                request_open(_app, project_paths(paths, Path::new("/")));
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_only_chart_files_and_makes_them_absolute() {
        let cwd = std::env::temp_dir();
        let absolute = cwd.join("b.OCEP").to_string_lossy().into_owned();
        let paths = project_paths(vec!["a.ocep".to_string(), "song.wav".to_string(), absolute.clone(), "--flag".to_string(), "old.ocp".to_string()], &cwd);
        assert_eq!(paths, vec![cwd.join("a.ocep").to_string_lossy().into_owned(), absolute]);
    }
}
