# 回滾「Catalogue」UI 重建,沿用舊設計系統

重建了十個大項(118 個 commit)後發現設計方向不對,且開發流程也已更新,所以整個回滾到重建前的 `main`。程式碼保存在 tag `ui-rebuild-end`(本機與 GitHub),舊計畫與紀錄在 `internal/board/ui-rebuild/`。沒有任何重建內容列入計畫;日後若要移植(例如選取態底色、日期選擇器外觀),從該 tag 取用。使用中的設計系統仍是 `novelink-design/` 與 `src/styles/`。
