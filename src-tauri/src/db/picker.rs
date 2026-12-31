//! On Windows the WebView2 process and its owner may have different integrity
//! levels. Let the owner present its own picker. No renderer-supplied paths.
use super::{extract, media};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

const MIB: u64 = 1024 * 1024;

fn image(mime: &str) -> bool {
    matches!(
        mime,
        "image/png" | "image/jpeg" | "image/gif" | "image/webp"
    )
}

fn supported(ext: &str, mime: &str) -> bool {
    image(mime)
        || mime.starts_with("text/")
        || mime == "application/json"
        || matches!(ext, "pdf" | "docx" | "xlsx")
}

#[cfg(windows)]
#[tauri::command]
pub async fn pick_lumen_files(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, super::DbState>,
    remaining: usize,
) -> Result<tauri::ipc::Response, &'static str> {
    if !(1..=4).contains(&remaining) {
        return Err("fileCount");
    }
    let root = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut types = media::ASSET_TYPES
            .iter()
            .filter_map(|(&ext, &mime)| supported(ext, mime).then_some(ext))
            .collect::<Vec<_>>();
        types.sort_unstable();
        let paths = rfd::FileDialog::new()
            .set_parent(&window)
            .add_filter("Lumen", &types)
            .pick_files()
            .unwrap_or_default();
        pack(&paths, &root, remaining).map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|_| "pickerFailed")?
}

// Raw IPC carries repeated length-prefixed pairs of UTF-8 filename and
// extracted text (or original image). No paths, JSON byte arrays or vault writes.
fn pack(paths: &[PathBuf], root: &Path, remaining: usize) -> Result<Vec<u8>, &'static str> {
    if paths.len() > remaining.min(4) {
        return Err("fileCount");
    }
    let mut out = Vec::new();
    for path in paths {
        let path = media::external_file(path, root).map_err(|_| "fileType")?;
        let (ext, mime) = media::asset_type(&path).ok_or("fileType")?;
        if !supported(&ext, mime) {
            return Err("fileType");
        }
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("fileType")?;
        let size = fs::metadata(&path).map_err(|_| "fileReadFailed")?.len();
        if size > if image(mime) { 5 * MIB } else { 128 * MIB } {
            return Err("tooLarge");
        }
        let bytes = if image(mime) {
            let mut data = Vec::new();
            fs::File::open(&path)
                .and_then(|file| file.take(5 * MIB + 1).read_to_end(&mut data))
                .map_err(|_| "fileReadFailed")?;
            if data.len() as u64 > 5 * MIB {
                return Err("tooLarge");
            }
            data
        } else {
            extract::from_file(name, &path, size)
                .filter(|s| !s.trim().is_empty())
                .ok_or("noText")?
                .into_bytes()
        };
        if bytes.is_empty() {
            return Err("fileReadFailed");
        }
        for part in [name.as_bytes(), bytes.as_slice()] {
            out.extend_from_slice(&(part.len() as u32).to_le_bytes());
            out.extend_from_slice(part);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selected_files_are_bounded_and_never_persisted() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("vault");
        fs::create_dir(&root).unwrap();
        let note = temp.path().join("日记.MD");
        let png = temp.path().join("test.png");
        fs::write(&note, "Hello").unwrap();
        fs::write(&png, [1, 0, 255]).unwrap();
        let selection = [note, png.clone()];
        let bytes = pack(&selection, &root, 2).unwrap();
        let mut cursor = bytes.as_slice();
        for part in ["日记.MD".as_bytes(), b"Hello", b"test.png", &[1, 0, 255]] {
            assert_eq!(&cursor[..4], &(part.len() as u32).to_le_bytes());
            assert_eq!(&cursor[4..4 + part.len()], part);
            cursor = &cursor[4 + part.len()..];
        }
        assert!(cursor.is_empty());
        assert!(pack(&[], &root, 1).unwrap().is_empty());
        assert_eq!(pack(&selection, &root, 1).unwrap_err(), "fileCount");
        fs::write(&png, []).unwrap();
        assert_eq!(pack(&selection, &root, 2).unwrap_err(), "fileReadFailed");
        fs::File::create(&png)
            .unwrap()
            .set_len(5 * MIB + 1)
            .unwrap();
        assert_eq!(pack(&[png], &root, 1).unwrap_err(), "tooLarge");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        for (path, issue) in [
            (root.join("config.json"), "fileType"),
            (temp.path().join("test.exe"), "fileType"),
            (temp.path().join("scan.pdf"), "noText"),
            (temp.path().join("blank.txt"), "noText"),
        ] {
            fs::write(&path, " ").unwrap();
            assert_eq!(pack(&[path], &root, 1).unwrap_err(), issue);
        }
    }
}
