# 復原用觸發器記錄反向 SQL,不用 SQLite 變更集

專案連線上的暫存觸發器(TEMP trigger)把每個變更的反向 SQL 記進暫存表 `undo_log`,復原與重做據此執行。兩者都不寫進專案檔,所以不需要 schema 步驟。復原跨頁面,撤銷後切到該操作所在的頁面;編輯器內的 Ctrl+Z 只撤銷文字;群組資料不納入,因為專案連線不能寫群組檔。歷史在關閉專案與 schema 遷移後清空;重做遇到目標已不存在時略過。

## Considered Options

SQLite session 變更集。可行性實驗證明往返可行,但需要 bindgen 與 libclang,在 Windows 上有建置風險,所以放棄。
