//! Listing and reading captured battle-log files from the output directory.
//! Pure filesystem logic, kept separate from the Tauri command wrappers so it
//! is directly unit-testable.

use std::fs;
use std::path::{Path, PathBuf};

/// Metadata for one captured battle-log file, sent to the UI.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogSummary {
    pub file_name: String,
    pub size_bytes: u64,
    pub created_ms: u64,
}

/// Convert a nanosecond epoch timestamp to milliseconds.
fn nanos_to_ms(nanos: u64) -> u64 {
    nanos / 1_000_000
}

/// Extract the created-time (ms) encoded in a `ptcgl-<nanos>.txt` filename.
fn nanos_to_name_created_ms(file_name: &str) -> Option<u64> {
    let stem = file_name.strip_prefix("ptcgl-")?.strip_suffix(".txt")?;
    stem.parse::<u64>().ok().map(nanos_to_ms)
}

/// List captured logs in `dir`, newest first. A missing directory yields an
/// empty list (nothing captured yet), not an error.
pub fn list_logs(dir: &Path) -> Result<Vec<LogSummary>, String> {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.to_string()),
    };
    let mut logs = Vec::new();
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_string();
        let Some(created_ms) = nanos_to_name_created_ms(&file_name) else {
            continue; // not a capture file
        };
        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        logs.push(LogSummary { file_name, size_bytes, created_ms });
    }
    logs.sort_by(|a, b| b.created_ms.cmp(&a.created_ms)); // newest first
    Ok(logs)
}

/// Resolve a bare log filename inside `dir`, rejecting path traversal.
pub fn resolve_log_path(dir: &Path, file_name: &str) -> Result<PathBuf, String> {
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
    {
        return Err(format!("invalid log file name: {file_name}"));
    }
    let path = dir.join(file_name);
    // Defense in depth: the joined path must stay within dir.
    if !path.starts_with(dir) {
        return Err("log path escapes the output directory".into());
    }
    Ok(path)
}

/// Read one captured log's text by bare filename.
pub fn read_log(dir: &Path, file_name: &str) -> Result<String, String> {
    let path = resolve_log_path(dir, file_name)?;
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("ptcgl-logs-{tag}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_created_ms_from_ptcgl_name() {
        assert_eq!(nanos_to_ms(1_700_000_000_000_000_000), 1_700_000_000_000);
        assert_eq!(nanos_to_name_created_ms("ptcgl-1700000000000000000.txt"), Some(1_700_000_000_000));
        assert_eq!(nanos_to_name_created_ms("other-123.txt"), None);
        assert_eq!(nanos_to_name_created_ms("ptcgl-abc.txt"), None);
    }

    #[test]
    fn list_logs_empty_when_dir_missing() {
        let dir = temp_dir("missing").join("nope");
        assert!(list_logs(&dir).unwrap().is_empty());
    }

    #[test]
    fn list_logs_sorted_newest_first() {
        let dir = temp_dir("sort");
        fs::write(dir.join("ptcgl-1000000000000000000.txt"), "old").unwrap();
        fs::write(dir.join("ptcgl-1700000000000000000.txt"), "new").unwrap();
        fs::write(dir.join("notalog.txt"), "ignore").unwrap();
        let logs = list_logs(&dir).unwrap();
        assert_eq!(logs.len(), 2, "non-ptcgl files ignored");
        assert_eq!(logs[0].file_name, "ptcgl-1700000000000000000.txt");
        assert_eq!(logs[1].file_name, "ptcgl-1000000000000000000.txt");
    }

    #[test]
    fn resolve_rejects_path_traversal() {
        let dir = temp_dir("guard");
        assert!(resolve_log_path(&dir, "../evil.txt").is_err());
        assert!(resolve_log_path(&dir, "a/b.txt").is_err());
        assert!(resolve_log_path(&dir, "..\\evil.txt").is_err());
        assert!(resolve_log_path(&dir, "ptcgl-1.txt").is_ok());
    }

    #[test]
    fn read_log_rejects_traversal_and_reads_valid() {
        let dir = temp_dir("read");
        fs::write(dir.join("ptcgl-1.txt"), "hello log").unwrap();
        assert!(read_log(&dir, "../secret.txt").is_err());
        assert_eq!(read_log(&dir, "ptcgl-1.txt").unwrap(), "hello log");
    }
}