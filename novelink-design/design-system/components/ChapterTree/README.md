ChapterTree 是寫作模組側欄的章節樹，以卷、章、場景三層結構列出稿件，並在每列右側顯示字數。

**使用時機。** 寫作模組的左側欄。設定庫的類型樹與條目樹沿用相同的列樣式，但右側改放條目數量。

**使用者需提供。** 樹狀資料（標題、層級、字數、是否展開）、目前選取的節點，以及展開、收合、重新排序與重新命名的行為。容器需有 `role="tree"`，每列 `role="treeitem"` 並設定 `aria-expanded` 與 `aria-selected`。

**規則。**
- 容器底色 `surface-0`，圓角 `radius-lg`；每列高度 `control-sm`（28px），圓角 `radius-md`，每一層縮排 16px（`space-4`），由 `--depth` 自訂屬性控制。
- 選取列使用 `accent-tint` 底色加 `accent-text` 文字；懸停列使用 `surface-1`。
- 字數使用 `mono-label` 與 `tabular-nums`，顏色 `ink-muted`，右對齊。
- 深度最多三層；更深的結構不可靠縮排表示，應改成麵包屑。
- 拖曳排序時顯示 2px 實線 `focus-ring` 作為插入位置，不要使用陰影。
