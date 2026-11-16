# Timeline surface

## Direction contract
THESIS: The timeline is a catalogue. Every event has a marker that sits exactly on its date on the axis, so order reads at a glance. No numbers are shown, only times. It refuses a wall of cards and decorative metaphors.
OWN-WORLD: The grammar of a record-label catalogue. One design, two themes: day (light grey ground, black hairlines) and catalogue (charcoal ground, soft-white hairlines). Three lane hues, red, blue and amber, mark lanes and are reused in the left index. Dates in monospace, names in Noto Sans TC. An optional layered pulse line under each lane, switchable.
STORY: The author reads for hours in either theme. The left index and the axis share one date and one name, so a jump from one lands on the other. A conflict shows as a small mark on its marker, never as a large panel.
FIRST VIEWPORT: Left, a 250px index grouped by lane (lane swatch, name, date), sorted by date. Main: title and scale tabs, a plot or list switch and a pulse-line switch. Under the axis, one row per lane; each event is a plain marker with a hairline down from the axis, its name below in density tiers. Plot and list are alternatives, never stacked; the list view is the full table (link, participants, state).
FORM: seed: none (pinned). Author's words: "日間、目錄版:基於兩者互為明亮、暗黑模式,我把他們當作一個設計" · "脈衝版:原先的多線條設計很好,可能可以作為可開關的設計保留。下面的大塊衝突標示不要" · "色條版:整體不採用,但是圖標對齊時間軸的設計可以採用" · "Q2改只顯示時間,索引只在內部代碼層的工程實現要注意".
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Engineering note
An order index may exist in code, for sorting, stacking and alignment. It is never shown in the UI.

## Reference sketches
`timeline/merged-light.html`, `timeline/merged-dark.html` (pulse on), `timeline/merged-list.html`. First viewport, 1440 x 900. The build matches their composition; they are not source.
