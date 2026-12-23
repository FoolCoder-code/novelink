# Changelog

## v0.1.1

The first build with installers and in-app updates. Write, organize a world database, plan a timeline and explore relationships in one place, on Windows and Linux, in Traditional Chinese and English.

### Download

- Windows: `Novelink_0.1.1_x64-setup.exe`
- Linux: `Novelink_0.1.1_amd64.AppImage`. The `.deb` package also works, but it does not update itself.

### New

- **Updates.** Novelink checks for a new version after it starts. You can turn this off in Global settings → General → Updates. A new version downloads in the background while you write. It installs only when you choose Restart and install, after you save or discard unsaved work.
- **Backups before upgrades.** Before a newer version upgrades a project or group file, it copies the old file to `backups/` in the same folder. It keeps the last five copies.
- **Mentions.**
  - `{{A}}` is the entry.
  - `{{A:relation:B}}` is what A calls B.
  - `{{A:relation:B:N}}` is the Nth name B goes by on that relation.
  - `{{A:relation:B:#}}` is the name of the relation.
  - Full-width `＠`, `：`, `＃` and digits work like their ASCII forms, and a typed `{{` closes itself.
- **Shared aliases.** Each entry can have one name for each entry it points to, across all the relations between them. Set it on the Relations tab, where relations are grouped by entry.
- **Interface levels and density.** Choose Full, Tidy, Simple or Minimal, and Compact or Comfortable, in Global settings → Appearance → Interface.
- **Events in the database.** You can create events and set their dates from the database, not only from the timeline.
- **Writing.** The scene box widens by its edge and grows with the text. Version history shows one snapshot or a comparison, and can delete a snapshot. Each project reopens at the last scene you wrote.
- **Status bar.** Saves and messages flash briefly in reverse colors. You can make the flash fade or snap back, and it always snaps back when the system asks for reduced motion.

### Before you install

- **Unsigned app.** Novelink is not code-signed yet. Windows may show a SmartScreen warning: choose More info → Run anyway, but only for a file you downloaded from this page.
- **WebView2.** Windows needs Microsoft Edge WebView2 Runtime. Windows 11 includes it.
- **Older versions.** After this version opens a project or group, older versions cannot open it. The backup in `backups/` still opens in the old version.
- **Settings.** If you used the 0.1.0 portable build, your projects and settings stay where they are.
