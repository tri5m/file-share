use std::sync::OnceLock;

/// 根据当前系统界面语言返回本地化文案，并替换 `{name}` 占位符。
pub fn tr(key: &str, values: &[(&str, String)]) -> String {
    tr_with_locale(is_zh_locale(), key, values)
}

fn tr_with_locale(zh: bool, key: &str, values: &[(&str, String)]) -> String {
    let template = match (zh, key) {
        (true, "pick_admin_files") => "选择要共享的文件",
        (false, "pick_admin_files") => "Choose files to share",
        (true, "pick_admin_directory") => "选择要共享的目录",
        (false, "pick_admin_directory") => "Choose folder to share",
        (true, "save_file") => "保存文件",
        (false, "save_file") => "Save file",
        (true, "already_running") => "FileShare 已经在运行中",
        (false, "already_running") => "FileShare is already running",
        (true, "open_app_failed") => "无法打开 FileShare：{error}",
        (false, "open_app_failed") => "Failed to open FileShare: {error}",
        (true, "source_missing") => "源文件不存在",
        (false, "source_missing") => "File missing",
        (true, "source_missing_gone") => "源文件已不存在",
        (false, "source_missing_gone") => "File missing",
        (true, "not_supported") => "当前系统不支持打开文件位置",
        (false, "not_supported") => "Cannot open file location",
        (true, "invalid_port") => "端口号无效",
        (false, "invalid_port") => "Invalid port",
        (true, "update_failed") => "检查更新失败",
        (false, "update_failed") => "Update failed",
        (true, "updater_init_failed") => "初始化更新器失败：{error}",
        (false, "updater_init_failed") => "Failed to initialize updater: {error}",
        (true, "update_check_failed") => "检查更新失败：{error}",
        (false, "update_check_failed") => "Failed to check for updates: {error}",
        (true, "update_install_failed") => "下载或安装更新失败：{error}",
        (false, "update_install_failed") => "Failed to download or install update: {error}",
        (true, "update_notes_fallback") => "请查看 GitHub 发布页面了解更新内容",
        (false, "update_notes_fallback") => "See the GitHub Releases page for release notes.",
        (true, "update_prompt") => "发现新版本 {new_version}\n当前版本: {current_version}\n\n{notes}\n\n是否立即下载并安装？安装完成后应用将自动重启。",
        (false, "update_prompt") => "New version {new_version} is available\nCurrent version: {current_version}\n\n{notes}\n\nDownload and install now? The app will restart automatically after installation.",
        (true, "check_update") => "检查更新",
        (false, "check_update") => "Check updates",
        (true, "latest_version") => "当前已经是最新版本。",
        (false, "latest_version") => "Already up to date.",
        (true, "new_version") => "发现新版本",
        (false, "new_version") => "Update available",
        (true, "about_title") => "关于 FileShare",
        (false, "about_title") => "About FileShare",
        (true, "about_desc") => "FileShare {version}\n局域网文件共享工具\n\n作者: Trifolium Wang\nGitHub: https://github.com/tri5m/file-share",
        (false, "about_desc") => "FileShare {version}\nLAN file sharing\n\nAuthor: Trifolium Wang\nGitHub: https://github.com/tri5m/file-share",
        (true, "show_window") => "显示窗口",
        (false, "show_window") => "Show window",
        (true, "quit") => "退出",
        (false, "quit") => "Quit",
        (true, "about") => "关于",
        (false, "about") => "About",
        (true, "stop_share") => "停止分享",
        (false, "stop_share") => "Stop sharing",
        (true, "start_share") => "启动分享",
        (false, "start_share") => "Start sharing",
        (true, "checking") => "检查中...",
        (false, "checking") => "Checking...",
        (true, "range_invalid") => "请求范围无效，文件大小为 {file_size} 字节",
        (false, "range_invalid") => "Invalid range. Size: {file_size} bytes",
        (true, "server_not_started") => "服务未启动",
        (false, "server_not_started") => "Not started",
        (true, "empty_text") => "文本不能为空",
        (false, "empty_text") => "Text is empty",
        (true, "text_only_edit") => "只能修改文本条目",
        (false, "text_only_edit") => "Only text items can be edited",
        (true, "admin_picker_required") => "管理端共享文件请使用系统文件选择器",
        (false, "admin_picker_required") => "Use the system file picker",
        (true, "please_select_file") => "请选择文件",
        (false, "please_select_file") => "Select a file",
        (true, "selected_file_missing") => "所选文件不存在",
        (false, "selected_file_missing") => "File missing",
        (true, "only_file") => "只能共享文件",
        (false, "only_file") => "Files only",
        (true, "paste_file_too_large") => "无本机路径的粘贴文件最大支持 {size}，请改用拖拽或选择文件",
        (false, "paste_file_too_large") => "Pasted files without a local path are limited to {size}. Please drag or choose the file instead.",
        (true, "item_missing") => "条目不存在",
        (false, "item_missing") => "Not found",
        (true, "text_no_download") => "文本无需下载",
        (false, "text_no_download") => "Text has no download",
        (true, "forbidden") => "管理端只能在服务器本机访问",
        (false, "forbidden") => "Local access only",
        (true, "text_snippet") => "文本片段",
        (false, "text_snippet") => "Text snippet",
        (true, "port_taken") => "端口 {port} 已被占用，请换一个端口或关闭占用该端口的程序",
        (false, "port_taken") => "Port {port} is in use.",
        (true, "port_failed") => "端口 {port} 启动失败：{error}",
        (false, "port_failed") => "Port {port} failed: {error}",
        (true, "dir_ctx_shared") => "共享目录",
        (false, "dir_ctx_shared") => "Shared folder",
        (true, "dir_ctx_contents") => "目录内容",
        (false, "dir_ctx_contents") => "Folder contents",
        (true, "dir_ctx_file") => "文件",
        (false, "dir_ctx_file") => "File",
        (true, "dir_io_not_found") => "{context}: 路径不存在",
        (false, "dir_io_not_found") => "{context}: Path not found",
        (true, "dir_io_permission_denied") => "{context}: 没有访问权限",
        (false, "dir_io_permission_denied") => "{context}: Permission denied",
        (true, "dir_io_read_failed") => "{context}: 读取失败",
        (false, "dir_io_read_failed") => "{context}: Failed to read",
        (true, "dir_password_save_failed") => "目录密码配置保存失败: {error}",
        (false, "dir_password_save_failed") => "Failed to save folder password settings: {error}",
        (true, "dir_config_save_failed") => "目录配置保存失败: {error}",
        (false, "dir_config_save_failed") => "Failed to save shared folder settings: {error}",
        (true, "dir_signature_invalid") => "目录访问签名无效",
        (false, "dir_signature_invalid") => "Invalid folder access signature",
        (true, "dir_auth_invalid") => "目录访问密码错误或签名无效",
        (false, "dir_auth_invalid") => "Incorrect folder password or invalid signature",
        (true, "dir_signature_replayed") => "目录访问签名已使用",
        (false, "dir_signature_replayed") => "Folder access signature already used",
        (true, "dir_not_a_folder") => "选择的路径不是目录",
        (false, "dir_not_a_folder") => "Selected path is not a folder",
        (true, "dir_current_not_a_folder") => "当前路径不是目录",
        (false, "dir_current_not_a_folder") => "Current path is not a folder",
        (true, "dir_not_found") => "共享目录不存在",
        (false, "dir_not_found") => "Shared folder not found",
        (true, "dir_out_of_root") => "目录路径超出共享范围",
        (false, "dir_out_of_root") => "Path is outside the shared folder",
        (true, "dir_path_invalid") => "目录路径无效",
        (false, "dir_path_invalid") => "Invalid folder path",
        (true, "dir_cannot_download") => "目录不能下载",
        (false, "dir_cannot_download") => "Folders cannot be downloaded directly",
        _ => key,
    };

    values
        .iter()
        .fold(template.to_string(), |acc, (name, value)| {
            acc.replace(&format!("{{{name}}}"), value)
        })
}

/// 缓存系统语言检测结果，避免在 macOS 上每次调用 `tr()` 都同步拉起 `defaults` 子进程。
fn is_zh_locale() -> bool {
    static IS_ZH: OnceLock<bool> = OnceLock::new();
    *IS_ZH.get_or_init(detect_zh_locale)
}

/// 优先读取桌面操作系统的 UI 显示语言，以保证系统托盘、原生文件框与 WebView 前端语言一致。
fn detect_zh_locale() -> bool {
    #[cfg(windows)]
    {
        if let Some(prefers_zh) = windows_prefers_zh() {
            return prefers_zh;
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(prefers_zh) = macos_prefers_zh() {
            return prefers_zh;
        }
    }

    if let Some(prefers_zh) = env_prefers_zh() {
        return prefers_zh;
    }

    false
}

fn env_prefers_zh() -> Option<bool> {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        let Ok(raw) = std::env::var(key) else {
            continue;
        };
        let normalized = raw.trim().trim_matches('"').to_lowercase();
        if normalized.is_empty()
            || matches!(
                normalized.as_str(),
                "c" | "c.utf-8" | "c.utf8" | "posix"
            )
        {
            continue;
        }
        return Some(is_zh_language_tag(&normalized));
    }
    None
}

#[cfg(windows)]
fn windows_prefers_zh() -> Option<bool> {
    use windows_sys::Win32::Globalization::{GetUserDefaultLocaleName, GetUserDefaultUILanguage};

    // 优先读取 Windows UI 显示语言（与 WebView2 的 navigator.language 一致），
    // 避免用户使用英文系统界面但设置中文区域格式时出现托盘与主窗口语言不一致。
    let lang_id = unsafe { GetUserDefaultUILanguage() };
    if lang_id != 0 {
        // Win32 PRIMARYLANGID(lang_id) == LANG_CHINESE (0x04)
        return Some((lang_id & 0x03ff) == 0x04);
    }

    let mut buffer = [0_u16; 85];
    let length = unsafe { GetUserDefaultLocaleName(buffer.as_mut_ptr(), buffer.len() as i32) };
    if length <= 0 {
        return None;
    }
    let tag = String::from_utf16_lossy(&buffer[..length as usize]);
    let trimmed = tag.trim_end_matches('\0').trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(is_zh_language_tag(trimmed))
}

fn is_zh_language_tag(value: &str) -> bool {
    value
        .trim()
        .trim_matches('"')
        .to_lowercase()
        .replace('_', "-")
        .starts_with("zh")
}

#[cfg(target_os = "macos")]
fn macos_prefers_zh() -> Option<bool> {
    if let Ok(output) = std::process::Command::new("defaults")
        .args(["read", "-g", "AppleLanguages"])
        .output()
    {
        let text = String::from_utf8_lossy(&output.stdout);
        if let Some(first_language) = text
            .lines()
            .map(|line| {
                line.trim()
                    .trim_end_matches(',')
                    .trim_matches('"')
                    .trim_matches('\'')
            })
            .find(|line| !line.is_empty() && !matches!(*line, "(" | ")"))
        {
            return Some(is_zh_language_tag(first_language));
        }
    }

    std::process::Command::new("defaults")
        .args(["read", "-g", "AppleLocale"])
        .output()
        .ok()
        .and_then(|output| {
            let locale = String::from_utf8_lossy(&output.stdout).trim().to_string();
            (!locale.is_empty()).then(|| is_zh_language_tag(&locale))
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_chinese_language_tags() {
        assert!(is_zh_language_tag("zh-CN"));
        assert!(is_zh_language_tag("zh_Hans_CN.UTF-8"));
        assert!(is_zh_language_tag("\"zh-TW\""));
        assert!(!is_zh_language_tag("en-US"));
        assert!(!is_zh_language_tag("ja-JP"));
    }

    #[test]
    fn all_registered_keys_have_both_chinese_and_english_templates() {
        let keys = [
            "pick_admin_files",
            "pick_admin_directory",
            "save_file",
            "already_running",
            "open_app_failed",
            "source_missing",
            "source_missing_gone",
            "not_supported",
            "invalid_port",
            "update_failed",
            "updater_init_failed",
            "update_check_failed",
            "update_install_failed",
            "update_notes_fallback",
            "update_prompt",
            "check_update",
            "latest_version",
            "new_version",
            "about_title",
            "about_desc",
            "show_window",
            "quit",
            "about",
            "stop_share",
            "start_share",
            "checking",
            "range_invalid",
            "server_not_started",
            "empty_text",
            "text_only_edit",
            "admin_picker_required",
            "please_select_file",
            "selected_file_missing",
            "only_file",
            "paste_file_too_large",
            "item_missing",
            "text_no_download",
            "forbidden",
            "text_snippet",
            "port_taken",
            "port_failed",
            "dir_ctx_shared",
            "dir_ctx_contents",
            "dir_ctx_file",
            "dir_io_not_found",
            "dir_io_permission_denied",
            "dir_io_read_failed",
            "dir_password_save_failed",
            "dir_config_save_failed",
            "dir_signature_invalid",
            "dir_auth_invalid",
            "dir_signature_replayed",
            "dir_not_a_folder",
            "dir_current_not_a_folder",
            "dir_not_found",
            "dir_out_of_root",
            "dir_path_invalid",
            "dir_cannot_download",
        ];

        for key in keys {
            let zh = tr_with_locale(true, key, &[]);
            let en = tr_with_locale(false, key, &[]);
            assert_ne!(zh, key, "missing zh translation for {key}");
            assert_ne!(en, key, "missing en translation for {key}");
        }
    }
}
