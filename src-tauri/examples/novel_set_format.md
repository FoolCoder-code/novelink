# 小說測資的原稿格式

一部小說 = 一個資料夾。所有內容都是手寫的；`novel_set` 只負責搬進專案，不會自己產生任何內容。

```text
source/
  project.json        專案、類型、曆法、軌道
  entries/*.json      條目，每個檔案是一個陣列
  relations/*.json    關係，每個檔案是一個陣列
  events/*.json       { "events": [...], "links": [...] }
  manuscript/*.md     稿件，依檔名順序讀
```

檢查（不留下任何檔案，會列出全部錯誤）：

```bash
src-tauri/target/debug/examples/novel_set internal/novel-set/source --check
```

## 共同規則

- 條目與事件用**名稱**互相指，所以名稱在整部小說裡不能重複。
- 長文字（LONG_TEXT）、事件說明、稿件可以用 `{{名稱}}` 提及條目或事件，名稱要一字不差。提及在畫面上會顯示成該名稱。
- 沒有值的欄位直接省略。不認得的鍵算錯誤。

## project.json

```json
{
  "name": "專案名稱",
  "notes": "作者寫給自己的備註",
  "meta": { "title": "", "author": "", "language": "zh-TW", "publisher": "", "series": "", "subjects": ["奇幻"] },
  "types": [
    { "name": "角色", "slots": [{ "name": "出身地", "kind": "RELATION", "targetType": "地點" }] },
    { "name": "術法", "color": "#8a5a9e", "shape": "circle", "slots": [{ "name": "代價", "kind": "TEXT" }] }
  ],
  "calendars": [{ "name": "曆法名", "hoursPerDay": 24, "minutesPerHour": 60, "yearZero": 0, "months": [{ "name": "一月", "days": 30 }] }],
  "lanes": [{ "name": "主線", "shape": "circle", "color": "#b4533a", "calendar": "曆法名" }]
}
```

- 內建類型不寫 `color`、`shape`，只列**多加的**欄位。內建欄位：角色有「全名」(TEXT)、「年齡」(NUMBER)、「簡介」(LONG_TEXT)；地點、物品、勢力各有「簡介」(LONG_TEXT)。「事件」不要列。
- `shape`：`circle`、`diamond`、`triangle`、`hexagon`、`rounded-square`。`color`：`#rrggbb`。
- `calendar` 省略就是西曆 `gregorian`。

| 欄位種類 `kind` | 額外設定 | 值的寫法 |
|---|---|---|
| `TEXT` | | `"文字"` |
| `LONG_TEXT` | | `"文字，可含 {{提及}}"` |
| `NUMBER` | `"unit": "歲"` | `42` |
| `DATE` | `"calendar": "曆法名"` | `[312, 4, 9]` |
| `SELECT` | `"choices": ["甲", "乙"]` | `"甲"` |
| `MULTI_SELECT` | `"choices": [...]` | `["甲", "乙"]` |
| `TAGS` | | `["標籤", "標籤"]` |
| `RELATION` | `"targetType": "地點"`, `"multiple": true` | `"名稱"` 或 `["名稱", "名稱"]` |
| `LIST` | `"calendar": "曆法名"` | `[{ "date": [312, 4, 9], "text": "發生的事" }]`，`date` 可省略，`text` 不能用提及 |
| `TABLE` | `"columns": [{ "name": "欄名", "kind": "TEXT" }]` | `[{ "欄名": "值" }]` |

欄位另有 `"required": true`、`"showInList": true`。

## entries

```json
[{ "type": "角色", "name": "名稱", "values": { "全名": "……", "年齡": 34, "簡介": "……" } }]
```

## relations

```json
[{ "from": "甲", "to": "乙", "kind": "師徒", "twoWay": false, "toNames": ["小乙"] }]
```

- 讀法是「甲 —師徒→ 乙」。
- `toNames` 是乙在這段關係裡的稱呼。`fromNames` 是甲的稱呼，只有 `twoWay: true` 才能有。
- 同一對條目可以有多個關係，但 `kind` 不能一樣。

## events

```json
{
  "events": [{ "title": "事件名稱", "lane": "主線", "start": [312, 4, 9], "end": [312, 4, 11], "place": "地點名稱", "people": ["甲", "乙"], "scene": "章名/場景名", "description": "……" }],
  "links": [{ "from": "前一個事件", "to": "後一個事件" }]
}
```

- 日期可以是 `[年]`、`[年, 月]`、`[年, 月, 日]`、`[年, 月, 日, 時]`，用軌道的曆法。沒有 `start` 的是未排程事件。`end` 省略就是單一時間點。
- `links` 讓後一個事件跟著前一個移動。

## manuscript

```markdown
# 第一卷 卷名
## 第一章 章名
### 場景名
{{甲}}推開門。

下一段。
```

- 場景標題下面沒有文字，就是還沒動筆的場景。章節寫在任何卷之前，就不屬於任何卷。
- 章名在全書不能重複，同一章裡的場景名也不能重複。
