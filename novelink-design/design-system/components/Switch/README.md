Switch 用於開／關型設定（專案設定、全域設定）。

**使用者需提供。** 一句描述「開啟後會發生什麼」的標籤，不用「啟用／停用」開頭。

**規則。**
- 使用 `<button role="switch" aria-checked>`，並以 `aria-labelledby` 指向標籤。
- 開啟時滑塊用 `on-accent`（深色），關閉時用 `surface-2`；不要改成白色。
- 需要多選時用 checkbox，不用多個 Switch。
