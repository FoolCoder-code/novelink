// The projects page: cards and list, the archive opened, and a menu opened on the rightmost card.
// The page sits inside the old shell, so 960px is the narrowest it can be measured.
const WIDTHS = [1400, 960]

const clickTab = (ctx, text) =>
  ctx.session.execute(`[...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent.trim().startsWith(arguments[0]))?.click()`, [text])

export default {
  name: 'projects',
  async run(ctx) {
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`projects: resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      await ctx.go('projects')
      await ctx.waitFor(() => ctx.bodyHas(ctx.fixture.project), `"${ctx.fixture.project}" in the list`)
      await ctx.step(`projects: the page has the fixture's states at ${label}px`, async () => {
        const seen = await ctx.session.execute(
          `const states = [...document.querySelectorAll('article [data-ui="status"]')].map((e) => e.dataset.state)
           return { states, groupHeaders: document.querySelectorAll('header.gh').length, archivedToggle: !!document.querySelector('[aria-controls="pv-archived"]') }`,
        )
        if (!seen.states.includes('missing')) throw new Error(`no missing card; states ${seen.states}`)
        if (seen.groupHeaders === 0) throw new Error('no group header')
        if (!seen.archivedToggle) throw new Error('no archive toggle')
        return `cards ${seen.states.join(',')}`
      })
      await ctx.check(`projects-cards@${label}`)
      await ctx.step(`projects: open the archive at ${label}px`, async () => {
        await ctx.session.execute(`document.querySelector('[aria-controls="pv-archived"]').click()`)
        await ctx.sleep(300)
        if (!(await ctx.bodyHas('封存的稿'))) throw new Error('the archived project is not shown')
      })
      await ctx.check(`projects-archive@${label}`)
      await ctx.step(`projects: a menu opens inside the window at ${label}px`, async () => {
        // The card whose menu button is furthest to the right is where a popup is most likely to leave the window.
        const placed = await ctx.session.execute(
          `const buttons = [...document.querySelectorAll('article [aria-haspopup="menu"]')].filter((b) => b.getBoundingClientRect().width > 0)
           buttons.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)
           buttons[0].click()
           return new Promise((resolve) => setTimeout(() => {
             const list = document.querySelector('[role="menu"]')
             const r = list.getBoundingClientRect()
             resolve({ left: r.left, right: r.right, bottom: r.bottom, width: innerWidth, height: innerHeight })
           }, 200))`,
        )
        if (placed.left < 0 || placed.right > placed.width + 1) throw new Error(`the menu is at ${placed.left}..${placed.right} in a ${placed.width}px window`)
        return `menu ${Math.round(placed.left)}..${Math.round(placed.right)}`
      })
      await ctx.check(`projects-menu@${label}`)
      await ctx.session.execute(`document.querySelector('[role="menu"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
      await clickTab(ctx, '清單')
      await ctx.sleep(300)
      await ctx.check(`projects-list@${label}`)
      await clickTab(ctx, '卡片')
      // The new-project page opens in this window. A real create is not driven: Browse opens a native folder picker
      // that the driver cannot control.
      await ctx.step(`projects: New opens the page in this window at ${label}px`, async () => {
        await ctx.click('新增專案', '[data-ui="button:primary"]')
        await ctx.waitFor(async () => (await ctx.hash()).startsWith('#/projects/new'), 'the new project route')
        await ctx.waitFor(async () => (await ctx.session.findAll('#np-name')).length > 0, 'the name field')
        await ctx.type('#np-name', '新的稿')
        const handles = await ctx.session.execute('return document.querySelectorAll("[role=dialog]").length')
        if (handles !== 0) throw new Error('a dialog opened')
      })
      await ctx.check(`new-project@${label}`)
      await ctx.step(`projects: the group kind shows its own fields at ${label}px`, async () => {
        await ctx.session.execute(`[...document.querySelectorAll('[role="radio"]')][1].click()`)
        await ctx.sleep(200)
        const shown = await ctx.session.execute('return { group: !!document.getElementById("np-group"), template: !!document.querySelector("[aria-labelledby=np-template]") }')
        if (shown.group || shown.template) throw new Error('the group form still shows the project-only fields')
      })
      await ctx.check(`new-group@${label}`)
      await ctx.step(`projects: Cancel returns to the list at ${label}px`, async () => {
        await ctx.click('取消', 'button')
        await ctx.waitFor(async () => (await ctx.hash()).startsWith('#/projects') && !(await ctx.hash()).includes('new'), 'the list route')
      })
      await ctx.session.execute(`document.querySelector('[aria-controls="pv-archived"]')?.getAttribute('aria-expanded') === 'true' && document.querySelector('[aria-controls="pv-archived"]').click()`)
    }
  },
}
