use std::{
    path::{Component, Path, PathBuf},
    sync::Arc,
};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tokio::{
    fs::{self, OpenOptions},
    io::AsyncWriteExt,
    sync::{broadcast, Mutex},
};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct DirectoryError {
    pub code: &'static str,
    pub message: String,
}

impl DirectoryError {
    fn invalid(message: impl Into<String>) -> Self {
        Self {
            code: "directory_path_invalid",
            message: message.into(),
        }
    }

    fn not_found(message: impl Into<String>) -> Self {
        Self {
            code: "directory_not_found",
            message: message.into(),
        }
    }

    fn permission(message: impl Into<String>) -> Self {
        Self {
            code: "directory_permission_denied",
            message: message.into(),
        }
    }

    fn not_folder(message: impl Into<String>) -> Self {
        Self {
            code: "directory_not_a_folder",
            message: message.into(),
        }
    }

    fn read_failed(message: impl Into<String>) -> Self {
        Self {
            code: "directory_read_failed",
            message: message.into(),
        }
    }

    pub(crate) fn from_io(error: std::io::Error, context: &str) -> Self {
        match error.kind() {
            std::io::ErrorKind::NotFound => Self::not_found(format!("{context}: 目录不存在")),
            std::io::ErrorKind::PermissionDenied => {
                Self::permission(format!("{context}: 没有访问权限"))
            }
            _ => Self::read_failed(format!("{context}: 目录读取失败")),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StoredDirectory {
    id: String,
    name: String,
    path: String,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PublicDirectory {
    pub id: String,
    pub name: String,
    pub available: bool,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AdminDirectory {
    pub id: String,
    pub name: String,
    pub path: String,
    pub available: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PublicDirectoryEntry {
    pub name: String,
    pub kind: String,
    pub path: String,
    pub size: u64,
    pub modified_at: Option<String>,
    pub available: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryListing {
    pub directory: PublicDirectory,
    pub path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<PublicDirectoryEntry>,
}

#[derive(Debug, Clone)]
pub struct DirectoryEvent {
    pub directory_id: String,
    pub relative_path: String,
}

#[derive(Clone)]
pub struct DirectoryManager {
    data_path: PathBuf,
    backup_path: PathBuf,
    entries: Arc<Mutex<Vec<StoredDirectory>>>,
    events: broadcast::Sender<DirectoryEvent>,
}

impl DirectoryManager {
    pub async fn load(data_dir: &Path) -> Result<Self, std::io::Error> {
        fs::create_dir_all(data_dir).await?;
        let data_path = data_dir.join("directories.json");
        let backup_path = data_dir.join("directories.json.bak");
        let entries = load_entries(&data_path, &backup_path).await;
        let (events, _) = broadcast::channel(64);

        Ok(Self {
            data_path,
            backup_path,
            entries: Arc::new(Mutex::new(entries)),
            events,
        })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<DirectoryEvent> {
        self.events.subscribe()
    }

    #[cfg(test)]
    pub fn empty_for_test(data_dir: &Path) -> Self {
        let (events, _) = broadcast::channel(4);
        Self {
            data_path: data_dir.join("directories.json"),
            backup_path: data_dir.join("directories.json.bak"),
            entries: Arc::new(Mutex::new(Vec::new())),
            events,
        }
    }

    pub async fn list(&self) -> Vec<PublicDirectory> {
        let entries = self.entries.lock().await.clone();
        let mut directories = Vec::with_capacity(entries.len());
        for entry in entries {
            let available = match fs::metadata(&entry.path).await {
                Ok(metadata) => metadata.is_dir(),
                Err(_) => false,
            };
            directories.push(PublicDirectory {
                id: entry.id,
                name: entry.name,
                available,
            });
        }
        directories
    }

    pub async fn list_admin(&self) -> Vec<AdminDirectory> {
        let entries = self.entries.lock().await.clone();
        entries
            .into_iter()
            .map(|entry| AdminDirectory {
                id: entry.id,
                name: entry.name,
                available: Path::new(&entry.path).is_dir(),
                path: entry.path,
            })
            .collect()
    }

    pub async fn add(&self, path: PathBuf) -> Result<PublicDirectory, DirectoryError> {
        let canonical = fs::canonicalize(&path)
            .await
            .map_err(|error| DirectoryError::from_io(error, "共享目录"))?;
        let metadata = fs::metadata(&canonical)
            .await
            .map_err(|error| DirectoryError::from_io(error, "共享目录"))?;
        if !metadata.is_dir() {
            return Err(DirectoryError::not_folder("选择的路径不是目录"));
        }

        let path_string = canonical.to_string_lossy().to_string();
        let mut entries = self.entries.lock().await;
        if let Some(existing) = entries.iter().find(|entry| entry.path == path_string) {
            return Ok(PublicDirectory {
                id: existing.id.clone(),
                name: existing.name.clone(),
                available: true,
            });
        }

        let now = now();
        let entry = StoredDirectory {
            id: Uuid::new_v4().to_string(),
            name: display_name(&canonical),
            path: path_string,
            created_at: now.clone(),
            updated_at: now,
        };
        let public = PublicDirectory {
            id: entry.id.clone(),
            name: entry.name.clone(),
            available: true,
        };
        entries.push(entry);
        if let Err(error) = persist_entries(&self.data_path, &self.backup_path, &entries).await {
            entries.pop();
            return Err(DirectoryError::read_failed(format!("目录配置保存失败: {error}")));
        }
        Ok(public)
    }

    pub async fn remove(&self, id: &str) -> Result<(), DirectoryError> {
        let mut entries = self.entries.lock().await;
        let before = entries.len();
        let removed = entries.iter().find(|entry| entry.id == id).cloned();
        entries.retain(|entry| entry.id != id);
        if entries.len() == before {
            return Err(DirectoryError::not_found("共享目录不存在"));
        }
        if let Err(error) = persist_entries(&self.data_path, &self.backup_path, &entries).await {
            if let Some(entry) = removed {
                entries.push(entry);
            }
            return Err(DirectoryError::read_failed(format!("目录配置保存失败: {error}")));
        }
        Ok(())
    }

    pub async fn path(&self, id: &str) -> Result<PathBuf, DirectoryError> {
        let entries = self.entries.lock().await;
        entries
            .iter()
            .find(|entry| entry.id == id)
            .map(|entry| PathBuf::from(&entry.path))
            .ok_or_else(|| DirectoryError::not_found("共享目录不存在"))
    }

    pub async fn list_entries(
        &self,
        id: &str,
        relative_path: &str,
    ) -> Result<DirectoryListing, DirectoryError> {
        let resolved = self.resolve(id, relative_path).await?;
        let metadata = fs::metadata(&resolved.absolute)
            .await
            .map_err(|error| DirectoryError::from_io(error, "目录内容"))?;
        if !metadata.is_dir() {
            return Err(DirectoryError::not_folder("当前路径不是目录"));
        }

        let entries = read_directory_entries(&resolved.root, &resolved.absolute).await?;
        let path = relative_string(&resolved.relative);
        let parent_path = if resolved.relative.as_os_str().is_empty() {
            None
        } else {
            Some(
                resolved
                    .relative
                    .parent()
                    .map(relative_string)
                    .unwrap_or_default(),
            )
        };
        let directory = self
            .public_directory(id)
            .await
            .ok_or_else(|| DirectoryError::not_found("共享目录不存在"))?;

        Ok(DirectoryListing {
            directory,
            path,
            parent_path,
            entries,
        })
    }

    async fn public_directory(&self, id: &str) -> Option<PublicDirectory> {
        let entries = self.entries.lock().await;
        entries.iter().find(|entry| entry.id == id).map(|entry| PublicDirectory {
            id: entry.id.clone(),
            name: entry.name.clone(),
            available: Path::new(&entry.path).is_dir(),
        })
    }

    pub async fn resolve(&self, id: &str, relative_path: &str) -> Result<ResolvedPath, DirectoryError> {
        let entry = {
            let entries = self.entries.lock().await;
            entries
                .iter()
                .find(|entry| entry.id == id)
                .cloned()
                .ok_or_else(|| DirectoryError::not_found("共享目录不存在"))?
        };
        let root = fs::canonicalize(&entry.path)
            .await
            .map_err(|error| DirectoryError::from_io(error, "共享目录"))?;
        let relative = validate_relative_path(relative_path)?;
        let candidate = root.join(&relative);
        let absolute = fs::canonicalize(&candidate)
            .await
            .map_err(|error| DirectoryError::from_io(error, "目录内容"))?;
        if !absolute.starts_with(&root) {
            return Err(DirectoryError::invalid("目录路径超出共享范围"));
        }
        Ok(ResolvedPath {
            directory_id: entry.id,
            root,
            relative,
            absolute,
        })
    }

    pub(crate) async fn emit(&self, event: DirectoryEvent) {
        let _ = self.events.send(event);
    }
}

#[derive(Debug, Clone)]
pub struct ResolvedPath {
    pub directory_id: String,
    pub root: PathBuf,
    pub relative: PathBuf,
    pub absolute: PathBuf,
}

fn validate_relative_path(value: &str) -> Result<PathBuf, DirectoryError> {
    let path = Path::new(value);
    if path.is_absolute() || value.contains('\0') {
        return Err(DirectoryError::invalid("目录路径无效"));
    }
    for component in path.components() {
        if matches!(component, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err(DirectoryError::invalid("目录路径无效"));
        }
    }
    Ok(path.to_path_buf())
}

fn display_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

fn relative_string(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

async fn read_directory_entries(
    root: &Path,
    directory: &Path,
) -> Result<Vec<PublicDirectoryEntry>, DirectoryError> {
    let mut reader = fs::read_dir(directory)
        .await
        .map_err(|error| DirectoryError::from_io(error, "目录内容"))?;
    let mut entries = Vec::new();

    while let Some(entry) = reader
        .next_entry()
        .await
        .map_err(|error| DirectoryError::from_io(error, "目录内容"))?
    {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let relative = path
            .strip_prefix(root)
            .map(relative_string)
            .unwrap_or_else(|_| name.clone());
        let symlink_metadata = fs::symlink_metadata(&path).await.ok();
        let resolved = fs::canonicalize(&path).await.ok();
        let available = resolved.as_ref().map(|value| value.starts_with(root)).unwrap_or(false);
        let metadata = if available {
            resolved.as_ref().and_then(|value| std::fs::metadata(value).ok())
        } else {
            None
        };
        let is_directory = metadata
            .as_ref()
            .map(|value| value.is_dir())
            .or_else(|| symlink_metadata.as_ref().map(|value| value.is_dir()))
            .unwrap_or(false);
        let modified_at = metadata
            .as_ref()
            .and_then(|value| value.modified().ok())
            .map(|value| chrono::DateTime::<Utc>::from(value).to_rfc3339());
        entries.push(PublicDirectoryEntry {
            name,
            kind: if is_directory { "directory" } else { "file" }.to_string(),
            path: relative,
            size: metadata
                .as_ref()
                .filter(|value| value.is_file())
                .map(|value| value.len())
                .unwrap_or(0),
            modified_at,
            available,
        });
    }

    entries.sort_by(|left, right| {
        right
            .kind
            .cmp(&left.kind)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
    Ok(entries)
}

fn now() -> String {
    Utc::now().to_rfc3339()
}

async fn load_entries(data_path: &Path, backup_path: &Path) -> Vec<StoredDirectory> {
    match read_entries(data_path).await {
        Ok(Some(entries)) => entries,
        Ok(None) => match read_entries(backup_path).await {
            Ok(Some(entries)) => entries,
            _ => Vec::new(),
        },
        Err(primary_error) => match read_entries(backup_path).await {
            Ok(Some(entries)) => {
                eprintln!(
                    "FileShare restored directory configuration from backup: {primary_error}"
                );
                entries
            }
            _ => {
                eprintln!("FileShare ignored invalid directory configuration: {primary_error}");
                Vec::new()
            }
        },
    }
}

async fn read_entries(path: &Path) -> Result<Option<Vec<StoredDirectory>>, std::io::Error> {
    if !fs::try_exists(path).await? {
        return Ok(None);
    }
    let data = fs::read_to_string(path).await?;
    if data.trim().is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "directory configuration is empty",
        ));
    }
    serde_json::from_str(&data)
        .map(Some)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))
}

async fn persist_entries(
    data_path: &Path,
    backup_path: &Path,
    entries: &[StoredDirectory],
) -> Result<(), std::io::Error> {
    if let Ok(existing) = fs::read_to_string(data_path).await {
        if !existing.trim().is_empty() && serde_json::from_str::<Vec<StoredDirectory>>(&existing).is_ok() {
            replace_contents(backup_path, existing.as_bytes()).await?;
        }
    }
    let data = serde_json::to_vec_pretty(entries)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
    replace_contents(data_path, &data).await
}

async fn replace_contents(path: &Path, data: &[u8]) -> Result<(), std::io::Error> {
    let parent = path
        .parent()
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "missing parent"))?;
    fs::create_dir_all(parent).await?;
    let file_name = path.file_name().and_then(|value| value.to_str()).unwrap_or("directories.json");
    let temp_path = parent.join(format!(".{file_name}.{}.tmp", Uuid::new_v4()));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp_path)
        .await?;
    let result = async {
        file.write_all(data).await?;
        file.flush().await?;
        file.sync_all().await
    }
    .await;
    drop(file);
    if let Err(error) = result {
        let _ = fs::remove_file(&temp_path).await;
        return Err(error);
    }
    if let Err(error) = fs::rename(&temp_path, path).await {
        let _ = fs::remove_file(&temp_path).await;
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn persists_and_restores_directory_configuration() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("shared");
        fs::create_dir_all(&source).await.unwrap();
        let manager = DirectoryManager::load(dir.path()).await.unwrap();
        let added = manager.add(source.clone()).await.unwrap();

        let restored = DirectoryManager::load(dir.path()).await.unwrap();
        let listed = restored.list().await;
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, added.id);
        assert_eq!(listed[0].name, "shared");
        assert!(listed[0].available);
    }

    #[tokio::test]
    async fn rejects_paths_outside_shared_root() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("root");
        fs::create_dir_all(&root).await.unwrap();
        let manager = DirectoryManager::load(dir.path()).await.unwrap();
        let added = manager.add(root).await.unwrap();

        let error = manager.resolve(&added.id, "../outside").await.unwrap_err();
        assert_eq!(error.code, "directory_path_invalid");
    }
}
