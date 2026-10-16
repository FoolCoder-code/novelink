SlotField 是設定庫條目中「一個欄位」的外殼：標籤在左，類型徽章（mono 11px，全大寫）在右，下方是對應類型的控制項。

**支援的類型。** TEXT、LONG TEXT、NUMBER、DATE、SELECT、MULTI-SELECT、TAGS、RELATION、LIST、TABLE、IMAGE。LIST 與 TABLE 外層要再包 ViewBar。RELATION 只能選擇指定類型群組中的條目，並在選單項目前顯示該類型的字形（glyph）。

**使用者需提供。** 欄位名稱（繁中加英文）、類型、選項或關聯的目標類型。

**規則。**
- 標籤一律用 `<label for>` 對應控制項；非原生控制項（pill 群組）改用 `aria-labelledby`。
- 數值與日期用 mono 11px 並開啟 tabular-nums。
- 主要別名使用 `nl-pill--primary`（Clay 色調），一個條目只能有一個。
- 移除按鈕必須有 `aria-label`，格式「移除 ＋值」。
