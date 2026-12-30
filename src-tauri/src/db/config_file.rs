//! A live, staged or recovered configuration can contain the OpenRouter key.
use super::AppConfig;
use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
#[cfg(unix)]
use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::Path;
use tempfile::NamedTempFile;

fn open(path: &Path) -> io::Result<File> {
    let entry = fs::symlink_metadata(path)?;
    if !entry.is_file() {
        return Err(ErrorKind::InvalidInput.into());
    }
    let file = File::open(path)?;
    #[cfg(unix)]
    {
        // Only change the permissions of the file we examined. In particular,
        // a link at a legacy temp path must never chmod an unrelated file.
        let actual = file.metadata()?;
        if actual.nlink() != 1 || (entry.dev(), entry.ino()) != (actual.dev(), actual.ino()) {
            return Err(ErrorKind::InvalidInput.into());
        }
        if actual.mode() & 0o7777 != 0o600 {
            file.set_permissions(fs::Permissions::from_mode(0o600))?;
        }
    }
    Ok(file)
}

pub(super) fn initialize(path: &Path) -> io::Result<()> {
    // An interrupted older save may have left a second copy of the key.
    // Preserve its contents for recovery and never reuse it as a write target.
    #[cfg(unix)]
    if let Err(e) = open(&path.with_extension("json.tmp")) {
        if !matches!(e.kind(), ErrorKind::NotFound | ErrorKind::InvalidInput) {
            return Err(e);
        }
    }
    match open(path) {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            let temp = stage(path, &AppConfig::default())?;
            match temp.persist_noclobber(path) {
                Ok(_) => Ok(()),
                Err(e) if e.error.kind() == ErrorKind::AlreadyExists => open(path).map(drop),
                Err(e) => Err(e.error),
            }
        }
        Err(e) => Err(e),
    }
}

pub(super) fn read(path: &Path) -> io::Result<AppConfig> {
    let file = match open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(AppConfig::default()),
        Err(e) => return Err(e),
    };
    let raw = io::read_to_string(file)?;
    Ok(serde_json::from_str(&raw).unwrap_or_default())
}

// Preserve ZIP extraction's exclusive-create check even for a repeated entry.
pub(crate) fn create_new(path: &Path) -> io::Result<File> {
    let mut options = File::options();
    #[cfg(unix)]
    options.mode(0o600);
    options.create_new(true).write(true).open(path)
}

fn stage(path: &Path, config: &AppConfig) -> io::Result<NamedTempFile> {
    let parent = path.parent().ok_or(ErrorKind::InvalidInput)?;
    // NamedTempFile creates Unix files with mode 0600 before the first write.
    let mut temp = NamedTempFile::new_in(parent)?;
    temp.write_all(&serde_json::to_vec_pretty(config)?)?;
    temp.as_file().sync_all()?;
    Ok(temp)
}

pub(crate) fn write(path: &Path, config: &AppConfig) -> io::Result<()> {
    // Keep the old file in place until atomic replacement, including Windows.
    stage(path, config)?.persist(path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::DbState;
    use tempfile::tempdir;

    type Test = Result<(), Box<dyn std::error::Error>>;

    #[test]
    fn config_replacement_preserves_legacy_bytes_and_exclusive_extraction() -> Test {
        let root = tempdir()?;
        let db = DbState::initialize(root.path().into())?;
        let path = &db.config_path;
        let old = path.with_extension("json.tmp");
        fs::write(&old, "interrupted")?;
        #[cfg(unix)]
        assert_eq!(fs::metadata(path)?.mode() & 0o777, 0o600);
        for key in ["local-test-one", "local-test-two"] {
            db.save_config(&AppConfig {
                openrouter_api_key: key.into(),
                ..AppConfig::default()
            })?;
            assert_eq!(db.load_config()?.openrouter_api_key, key);
            assert_eq!(fs::read_to_string(&old)?, "interrupted");
            #[cfg(unix)]
            assert_eq!(fs::metadata(path)?.mode() & 0o777, 0o600);
        }
        let imported = root.path().join("staged.json");
        create_new(&imported)?.write_all(b"first")?;
        #[cfg(unix)]
        assert_eq!(fs::metadata(&imported)?.mode() & 0o777, 0o600);
        assert_eq!(
            create_new(&imported).unwrap_err().kind(),
            ErrorKind::AlreadyExists
        );
        assert_eq!(fs::read(&imported)?, b"first");
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn startup_protects_legacy_config_and_leftover_without_reserializing() -> Test {
        let root = tempdir()?;
        let config = root.path().join("config.json");
        let leftover = config.with_extension("json.tmp");
        let legacy = r#"{"openrouterApiKey":"legacy-test","futureSetting":42}"#;
        for path in [&config, &leftover] {
            fs::write(path, legacy)?;
            fs::set_permissions(path, fs::Permissions::from_mode(0o644))?;
        }
        let db = DbState::initialize(root.path().into())?;
        assert_eq!(db.load_config()?.openrouter_api_key, "legacy-test");
        for path in [&config, &leftover] {
            assert_eq!(fs::metadata(path)?.mode() & 0o777, 0o600);
            assert_eq!(fs::read_to_string(path)?, legacy);
        }
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn config_links_never_read_or_chmod_another_file() -> Test {
        use std::os::unix::fs::symlink;
        let root = tempdir()?;
        let other = root.path().join("other");
        let config = root.path().join("config.json");
        let leftover = config.with_extension("json.tmp");
        fs::write(&other, "unrelated")?;
        fs::set_permissions(&other, fs::Permissions::from_mode(0o644))?;
        symlink(&other, &leftover)?;
        let db = DbState::initialize(root.path().into())?;
        db.save_config(&AppConfig::default())?;
        fs::remove_file(&config)?;
        symlink(&other, &config)?;
        assert!(db.load_config().is_err());
        assert!(db.save_config(&AppConfig::default()).is_err());
        fs::remove_file(&config)?;
        fs::hard_link(&other, &config)?;
        assert!(initialize(&config).is_err());
        assert_eq!(fs::metadata(&other)?.mode() & 0o777, 0o644);
        assert_eq!(fs::read_to_string(&other)?, "unrelated");
        Ok(())
    }
}
