# Changelog

## Unreleased

## v0.1.4

A projects and groups release: automatic backups, three new project settings pages, joining, leaving and changing groups, field links in scene text, and editor settings that take effect, with Global settings regrouped and fixes for narrow windows, larger interface scales and overlays.

Projects and groups keep their file version: v0.1.4 opens files from v0.1.3 without upgrading them.

### Added

- **Automatic backups.** Turn them on in Project settings → General, or in a group's settings. At the chosen interval, and when the file closes, Novelink keeps a copy of the database in `backups/auto/` beside it if it changed, and keeps the last 20, apart from the copies made before an upgrade. Pictures in `assets/` are not copied. The same card lists the backups and restores one in place, after backing up the current content first; the undo history is cleared.
- **Project settings pages.** Project settings has three more pages. Group and location shows the project's group and its folder, and opens the folder. Aliases and export saves the project's entries and their aliases as a CSV file, the inherited entries too, with the columns handle, name, type, source, alias key and alias, one row per alias. A cell that starts with `=`, `+`, `-`, `@` or a tab gets a leading `'`, so a spreadsheet opens it as text and not as a formula. Danger zone removes the project from the list, or moves its folder to the system trash once you type the project name. If the move fails, the folder stays as it was.
- **Join, leave or change a group.** In Project settings → Group and location, a project on its own can join a known group, and a project in a group can leave it or change to another one. Leaving copies what the project showed of the group into the project: entry types and fields, entries with their values, relations and names, calendars, lanes and events, with the project's overrides kept in the copies and every mention still pointing where it did. The group's event links, which a project does not show, stay in the group. After that the two are independent, and the group's folder is not changed. Changing is leaving and then joining, as one write to the file: the new group's refusals are checked before the project leaves, and if the join still fails, or the app stops midway, the project stays in its old group. The old group's member list drops the project and the new one lists it, also when a backup restore changes the group. When the project and the group have entry types or calendars of the same name, a dialog lists them and asks: merge into the group's types, keep both, or cancel. Merged types take the group's shape and color. A field merges into the group's field of the same name and kind when it keeps its values' meaning (choices match by label, numbers need the same unit); any other field stays the project's, with 「（本專案）」 added to its name when a group field has that name, since field links find fields by name. A calendar of the same name merges into the group's when its months and hours match; otherwise, or when keeping both, the join is refused, naming the calendar, because calendar names must be unique. Each one backs up the project file first. That backup is listed with the others, marked as made before a group change, and automatic backups never push it out; restoring it puts the project back in its old group. Restoring any backup now brings back the group the project had then, and waits while another window has the project open if that would change its group. The undo history is cleared after a change, and kept when a change is refused. A project open in another window cannot change its group. A handle that the group's entries also have refuses the join, naming the handles, and so does a project that holds the group's data because it left that group before.
- **Date format.** The date format in Global settings now sets how snapshot and backup times are shown, and the date of a project last opened two weeks ago or more. Snapshot and backup times now show the year.
- **Field links.** In scene text, `{{handle.field}}` shows the value of the entry's field, formatted as on the entry page; for a group entry, the project's override wins. In the mention picker, type `.` after the entry to list its fields with their values. Text, number, date and single-choice fields show their value, and an empty one shows the field's name, dimmed. Other kinds of field are not shown yet: their link shows as broken, and picking one says so in the status bar. A link to a removed entry or field shows as broken, like other mentions.
- **Editor settings.** The editor card in Global settings → Writing and defaults now changes the editor: the line height (at the default text size; the other sizes and focus mode keep their ratio to it), a two-character indent at the start of each paragraph where the system's text box can indent every paragraph (elsewhere the switch is dimmed, with a note), and spell checking with its language.
- **Global settings layout.** Global settings has six groups: General, Behavior, Appearance, Writing and defaults, AI, and About. Language and date format are under General, panels and focus mode, timeline lane range, graph performance and keybinds under Behavior, and the log file on the About page. A link to a page that moved opens the page that holds it now. The event look card shows a preview of a sample timeline in the chosen look, which changes as you pick.

### Fixed

- **Smoke test.** `pnpm e2e` finds a project's open button on the redesigned projects page again, so its checks after opening the project run.
- **Word count island.** On the writing page, every figure is followed by its unit, the with-punctuation figures too, and they all sit one gap apart. Only the scene figure is in the accent color; the others are in the text color.
- **Projects page speed.** The projects page scrolls and responds faster on Linux. Only the frame around each group still blurs the background, not each project card inside it as well.
- **Folder menus.** A group's ⋯ menu shows above the next group's frame, which used to cover it.
- **Overlays.** Menus, tips and panels open above the rest of the window in one order: the command palette above dialogs, menus and tips above both, and the status bar above focus mode. A new Layout setting chooses when focus mode shows the status bar: always, only while there is a message (the default), or never, in which case messages show once you leave focus mode. While the bar shows, the line being typed and the word count stay clear of it. In focus mode, the scene name and the Esc hint stay at the top while the text scrolls, and the line being typed stays clear of them. Ctrl+K no longer opens the palette over a dialog. A menu near the foot or the right edge of the window opens upward or leftward to stay in view, and the lane panel, relation suggestions, event tips and date pickers no longer hide behind the sidebar, the status bar or the event's date labels. An open menu takes the focus, on its first item that can run or on the current choice, and closes on a click outside or when the page scrolls under it, and the scrollbar of the list under it no longer shows through it; Esc or a pick hands the focus back to what opened it. Dimmed items stay reachable with their reason, such as why a group in use cannot be deleted. On an entry page, Shift+F10 on a field's width grip opens its width menu.
- **Narrow windows.** At 960 wide, and at larger interface scales, text and buttons no longer get cut off or overlap on these screens. Where the library has no room for both the entry list and an entry, it shows one of them, and Back returns from the entry to its row in the list. On the writing page, where the text and its right panel do not both fit, a button in the header shows the panel, and Back returns to the caret. The overview's stat tiles fill the row and its cards keep their rows inside. The entry list keeps New entry on its title row, and the table view keeps names, sources and mentions on one line. The entry header's buttons wrap instead of cutting Save off. In the date picker, the year steps move under the year box when the cell is narrow. A field's badges and buttons stay whole, and its type label shows whole or not at all. The list fields view gives each field its own line when narrow. On the writing page, the breadcrumb takes its own row. The slot designer stacks its inspector by the page's width, not the window's, and stacks each slot when narrow. The relations table stacks each relation in a narrow panel, so the Remove column no longer covers the aliases.
- **Projects list.** In the list layout, a project's name no longer wraps one character per line when the window is narrow. A narrow row puts the name on its own line, cut short with an ellipsis if it is too long, and shows the counts and the date under it. Point at a name to see all of it.

## v0.1.3

A timeline release: a new event look with three designs, link dots you drag between events, a reworked event panel, and an event type whose only fixed field is its time.

Projects and groups opened with v0.1.3 are upgraded (project version 24, group version 16) and can no longer be opened by v0.1.2. The old file is copied to `backups/` first.

### Fixed

- **Gregorian's name.** The built-in calendar is named in your interface languages, as 公曆, Gregorian or both, not always as 公曆 Gregorian. No other calendar can take either name.
- **Click to create.** A click on a lane opens a new event that lasts the clicked unit, with its end set to its start, not one without an end. At the hour scale it ends one hour later, since an hour end is an exact time.
- **Calendar names.** A calendar already named 公曆 or Gregorian keeps its name when it is edited.
- **Selecting a short event.** A selected event whose name sits beside it outlines its core and its name tag each at their own edge, as a long bar is outlined, not in one loose box around both.
- **Locked tabs.** A side-panel tab that cannot be used, such as Links while an event is being created, is now dimmed. It looked like any other tab before.
- **Opening merged events.** A click on merged short events zooms in to them. It used to start a new event on the lane instead.

### Added

- **Open a linked event.** A click on a link in the Links tab selects the event at its other end and scrolls the timeline to it.
- **Link dots.** Hovering an event slides a dot out past each side of its core; its links move onto the dots and a name beside it moves aside with them, and all of it slides back when the pointer leaves. Drag a dot toward another event and it puts out its dots too; release on one to link those two ends, or to unlink them if they are already linked. Before the release the line says which: solid for a new link, a red dash for removing one. Release elsewhere or press Escape to cancel. The Links tab still adds links by keyboard.
- **Link focus.** Selecting an event that has links fades every event it does not link to and draws its links over the events, so a long bar no longer hides them. An event with no links fades nothing.
- **Event look.** Every event's time is drawn as one core at its exact place and width, a range with accent edges or a point's mark, and a name that does not fit in it sits in a framed tag beside it. Links join the middle of the core's start or end side, and a link to an event partly or wholly outside the view runs off its edge instead of disappearing. Beside a name, a link either turns in a small gap the name leaves for it or runs under the name: choose in Global settings → Timeline → Event look. A thin event or one whose name has no room shows its name and length in a tooltip that no lane cuts off. Global settings → Timeline → Event look offers three designs (core and tag, the same with a triangle under thin cores, or a name card with the time as a rail along its bottom) and two ways to handle crowding: stack rows so every name shows, or pack by time so lanes stay short. A core too short for its name can be drawn as its accent ends only, as a solid bar, or framed like a wide one, and a switch gives every range core a deeper tint.
- **Previews in the event's shape.** Dragging an event, or the preview of a new one, now draws it as the event itself is drawn: its true length, with a name that does not fit beside it in a dashed tag, so a short preview's name is no longer cut off. In the card design the preview is a card.
- **Merged short events.** Three or more close events of one length, shorter than the view's unit, merge at the top of their lane into one I-beam from the first start to the last end, or a count chip, with how many there are. Hover lists them; a click opens them at their own scale, where each shows. A longer event never joins a shorter run, and fewer than three show as usual. Choose the look, or turn it off, in Global settings → Timeline → Event look.

### Changed

- **Event fields.** The timeline sets only an event's time. Its participants, place and summary are now ordinary fields of the event type, with their values kept: rename, retarget or delete them, or add your own relation fields, in the database. The graph ties an event to every entry named in any of its relation fields, by the field's name, and the event panel no longer shows a place or links to it. Opening a file upgrades it to project version 24 or group version 16, which older versions of Novelink cannot open.
- **Any type.** A relation field with no target type is labelled Any type, and takes an entry of any type.
- **Adding a link.** Pick the other event in one searchable list, nearest in time first, then one of the four pairs of sides. While you choose, the timeline draws the link as a faint dashed ghost: to the event the list is on, then to the picked one, with the pair under the pointer or the chosen one. Each pair is drawn, this event above the other with the link between the chosen ends, and named beside its bars, such as "this end" over "their start".
- **Month wheels.** The event panel docks a month wheel beside the start and another beside the end, each scrolling with its own dates instead of one wheel for the side last used. Near the panel's edge a wheel fades out with its dates rather than being cut off in a straight line.
- **Event time.** The event panel pins the event's time above what scrolls: how long it lasts on a line, its start and end under the line's ends. The date editor stays open under it.
- **Link sides.** Each link in the Links tab names both sides, as in "this start · their end", since a link has no direction.
- **Thin ranges.** The triangle under a thin range is now its own design in Global settings → Timeline → Event look; the default design draws none.

## v0.1.2

A patch release: the window closes again on Windows, the timeline draws every event at its true place and length, and end dates include their whole day, month or year.

### Fixed

- **Closing the window.** On the writing page, the timeline, an entry page or a settings page, the close button did nothing, because the window was not allowed to finish closing after checking for unsaved changes. It now closes.
- **Motion switches.** When the system asks for less motion (on Windows, Animation effects turned off), the motion switches in Global settings could be turned on but nothing moved. They are now dimmed while the system setting is on, and say where to change it.
- **Timeline opening.** Without a view you moved to, a calendar opens centred on its busiest stretch of events, not on its first event. A story with old history now opens on its main events.
- **Timeline labels.** A unit too short for its label, such as a five-day month on a custom calendar, keeps its line but no longer prints a label over the next one.
- **Skip buttons.** With nothing selected, the buttons for the nearest event off screen bring it into view and mark it for a moment, without opening the side panel. With an event selected, they still step through its lane and keep the panel open.
- **Event place link.** The link below an event in the timeline panel said "Open in database" but opened the event's place. The panel now ends with two links, Go to event entry and Go to event place entry, always in view.
- **Timeline gridlines.** Each gridline sits under its own label. Months and custom calendar units are not all the same length, and the lines used to drift away from their labels.
- **Timeline layout.** Fold buttons, lane marks and calendar names share one left edge, and the arrows sit at the two edges of the track. The axis and each lane's name stay in view while a tall calendar scrolls, and a bar that starts left of the view keeps its title in view.
- **True scale.** Every event is drawn at its exact place on the axis. A range shorter than a marker is a thin bar at its true width, at least 2 px, with its name beside it; its ends cannot be dragged at that scale, so zoom in or use Alt+Shift+arrow keys. A point's marker is centred on its time. A range reaching decades past the view stays exact at the hour scale. Links between events run under the events, and a link from a point starts after its name, not across it. A range that thin has a small triangle under it to aim at, and it shares the accent of other ranges' ends.
- **Lane range.** A lane looks at the view and one unit past each side, the same range for folding and for its height: with no events there it folds, and with some it is only as tall as their rows. Change how many units in Global settings → Lane range. A calendar no longer folds itself because its lanes did, so its axis and arrows stay; only a calendar with no lanes and no events starts folded.
- **Lane spacing.** The space above and below the rows is even and set by the row gap, and the empty row kept below every lane is gone.
- **Empty calendars.** A calendar with no lanes and no events of its own starts folded.

### Added

- **Event panel tabs.** The timeline's side panel has three tabs. Data holds the title and lane, with the dates as text. Links lists the linked events above and the search to add one below. Time shows the start at the top and the end at the bottom, with the time between them in the middle, such as 2 years 3 months, counted in the event's calendar. A chosen event opens ready to edit, without an Edit button; Save and Cancel show once something changes. Section names in the panel stand out more. A new event's Links tab opens once it is created, and a date that needs fixing opens the Time tab.
- **Axis labels.** The timeline's axis shows the whole date once, on the first label in view, and after that only what changes, such as 19:00 then 20:00, or 07-17 00:00 when the day turns.
- **Sideways scrolling.** Shift and the mouse wheel move the timeline left and right.
- **Timeline motion.** The timeline slides to where you move it, and lanes and calendars fold and unfold in height, and an event moved or stretched with Alt+arrow keys slides or stretches to its new place, so you can see where things went. Each keyboard step also marks the stretch of time it changed for a moment, with the step beside it, such as +1 month; the mark shows even with motion off. Turn it off in Global settings → Appearance → Interface → Motion; it is always off when the system asks for reduced motion.
- **Fold locks.** Middle-click a lane's or a calendar's fold button to keep it as it is, open or folded, over scale changes and restarts; middle-click again to unlock. Right-click it (or press the Menu key) to choose: fold automatically, keep open, or keep folded. A click on a locked button turns it the other way and keeps it locked there. A locked button shows a lock in place of its arrow. Locks are kept per project.

### Changed

- **Event ends.** An end date now includes its whole day, month or year: an event from 2 to 4 October lasts three days, and one that starts and ends on the same day lasts that day. Hour ends stay exact times. Bars, lengths, overlaps, drags, key steps and linked events all follow this, so existing ranges now draw one unit longer, including ones made by dragging in earlier versions. A drag or key step saves at the finer of the event's precision and the view's, so moving an hour event at year scale keeps its hours.
- **License.** Novelink is free software under the GNU General Public License v3.0 or later.
- **Security.** The bundled SQLite and other dependencies are updated to patched versions. Release builds pin every build step and keep the signing key in a protected environment.
- **README.** The README has screenshots and a Traditional Chinese version.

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
