#![cfg(target_os = "linux")]

use std::env;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Workaround {
    NvSync,
    Shm,
    Legacy,
}

impl Workaround {
    fn variable(self) -> (&'static str, &'static str) {
        match self {
            Self::NvSync => ("__NV_DISABLE_EXPLICIT_SYNC", "1"),
            Self::Shm => ("WEBKIT_DMABUF_RENDERER_FORCE_SHM", "1"),
            Self::Legacy => ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"),
        }
    }
}

const KNOWN_VARIABLES: [&str; 3] = [
    "__NV_DISABLE_EXPLICIT_SYNC",
    "WEBKIT_DMABUF_RENDERER_FORCE_SHM",
    "WEBKIT_DISABLE_DMABUF_RENDERER",
];

pub fn choose(
    get: &dyn Fn(&str) -> Option<String>,
    wayland: bool,
    nvidia: bool,
) -> Option<Workaround> {
    if KNOWN_VARIABLES
        .iter()
        .any(|name| get(name).is_some_and(|v| !v.is_empty()))
    {
        return None;
    }
    match get("NOVELINK_WEBKIT_RENDERER")
        .filter(|v| !v.is_empty())
        .as_deref()
    {
        Some("native") => None,
        Some("nvsync") => Some(Workaround::NvSync),
        Some("shm") => Some(Workaround::Shm),
        Some("legacy") => Some(Workaround::Legacy),
        _ => (wayland && nvidia).then_some(Workaround::NvSync),
    }
}

fn user_overrode(names: impl IntoIterator<Item = impl AsRef<str>>) -> bool {
    names
        .into_iter()
        .any(|n| n.as_ref().starts_with("WEBKIT_") || n.as_ref().starts_with("__NV_"))
}

/// Call first in `run()`, before Tauri/GTK start and before any thread is spawned.
pub fn apply() -> Option<Workaround> {
    let names = env::vars_os()
        .filter(|(_, v)| !v.is_empty())
        .filter_map(|(k, _)| k.into_string().ok());
    if user_overrode(names) {
        return None;
    }
    let get = |k: &str| env::var(k).ok();
    let wayland = get("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
        || get("XDG_SESSION_TYPE").as_deref() == Some("wayland");
    let nvidia = Path::new("/proc/driver/nvidia").exists();
    let choice = choose(&get, wayland, nvidia)?;
    let (key, value) = choice.variable();
    // SAFETY: runs at the top of `run()` while the process is still single-threaded,
    // before Tauri/GTK start, so no other thread reads the environment concurrently.
    unsafe { env::set_var(key, value) };
    Some(choice)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn run_choose(pairs: &[(&str, &str)], wayland: bool, nvidia: bool) -> Option<Workaround> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        choose(&|k: &str| map.get(k).cloned(), wayland, nvidia)
    }

    #[test]
    fn wayland_and_nvidia_selects_nvsync() {
        assert_eq!(run_choose(&[], true, true), Some(Workaround::NvSync));
    }

    #[test]
    fn wayland_only_is_none() {
        assert_eq!(run_choose(&[], true, false), None);
    }

    #[test]
    fn nvidia_only_is_none() {
        assert_eq!(run_choose(&[], false, true), None);
    }

    #[test]
    fn preset_webkit_variable_is_none() {
        let pairs = [("WEBKIT_DISABLE_DMABUF_RENDERER", "1")];
        assert_eq!(run_choose(&pairs, true, true), None);
    }

    #[test]
    fn preset_nv_variable_is_none() {
        let pairs = [("__NV_DISABLE_EXPLICIT_SYNC", "1")];
        assert_eq!(run_choose(&pairs, true, true), None);
    }

    #[test]
    fn empty_preset_variable_does_not_block() {
        let pairs = [("WEBKIT_DMABUF_RENDERER_FORCE_SHM", "")];
        assert_eq!(run_choose(&pairs, true, true), Some(Workaround::NvSync));
    }

    #[test]
    fn renderer_native_is_none() {
        let pairs = [("NOVELINK_WEBKIT_RENDERER", "native")];
        assert_eq!(run_choose(&pairs, true, true), None);
    }

    #[test]
    fn renderer_nvsync() {
        let pairs = [("NOVELINK_WEBKIT_RENDERER", "nvsync")];
        assert_eq!(run_choose(&pairs, false, false), Some(Workaround::NvSync));
    }

    #[test]
    fn renderer_shm() {
        let pairs = [("NOVELINK_WEBKIT_RENDERER", "shm")];
        assert_eq!(run_choose(&pairs, false, false), Some(Workaround::Shm));
    }

    #[test]
    fn renderer_legacy() {
        let pairs = [("NOVELINK_WEBKIT_RENDERER", "legacy")];
        assert_eq!(run_choose(&pairs, true, true), Some(Workaround::Legacy));
    }

    #[test]
    fn unknown_renderer_falls_through_with_wayland_nvidia() {
        let pairs = [("NOVELINK_WEBKIT_RENDERER", "bogus")];
        assert_eq!(run_choose(&pairs, true, true), Some(Workaround::NvSync));
    }

    #[test]
    fn unknown_renderer_falls_through_without_wayland_nvidia() {
        let pairs = [("NOVELINK_WEBKIT_RENDERER", "bogus")];
        assert_eq!(run_choose(&pairs, false, false), None);
    }

    #[test]
    fn empty_renderer_falls_through() {
        let pairs = [("NOVELINK_WEBKIT_RENDERER", "")];
        assert_eq!(run_choose(&pairs, true, true), Some(Workaround::NvSync));
    }

    #[test]
    fn user_overrode_detects_prefixes() {
        assert!(user_overrode(["WEBKIT_FOO"]));
        assert!(user_overrode(["__NV_BAR"]));
        assert!(!user_overrode(["PATH", "HOME", "NOVELINK_WEBKIT_RENDERER"]));
    }
}
