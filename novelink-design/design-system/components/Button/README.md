Button 是觸發動作的主要控制項，有 primary、secondary、ghost 三種變體與 xs、sm、md、lg 四種高度。

**使用時機。** 每個畫面最多一個 primary（陶土色），代表此畫面最主要的動作，例如「新增專案」。次要動作用 secondary，工具列與取消類動作用 ghost。

**使用者需提供。** 按鈕文字（動詞開頭，繁中或中英並列）；可選的 16px 線條圖示放在文字前。圖示按鈕需另加 `aria-label`，並使用 `control-md` 的方形寬度。

**規則。**
- Primary 的文字顏色固定 `on-accent`，不改成白色。
- 高度只取 `control-xs`、`control-sm`、`control-md`、`control-lg`；同一列的按鈕取同一級。
- 停用狀態使用 `disabled` 屬性，不用透明度模擬。
- 不要在同一個區塊放兩個 primary；不要用 primary 做刪除，刪除用 secondary 加 `danger` 文字並要求確認。
- 焦點環由全域 `:focus-visible` 提供，不要覆寫。
