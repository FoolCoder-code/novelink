// The global settings page: the tabs that are built from the shared set are measured at two widths, and the
// interface scale is driven for real, since it zooms the whole page and the new design must follow it.
// The page sits inside the old shell, so 960px is the narrowest it can be measured.
const WIDTHS = [1400, 960]
const TABS = ['general', 'appearance', 'editor', 'keybinds', 'files', 'developer', 'about', 'ai'] // 'presets' follows in ticket 08g

const bigButton = (ctx) =>
  ctx.session.execute(`const b = document.querySelector('[data-ui^="button"]'); return b ? b.getBoundingClientRect().height : 0`)

export default {
  name: 'settings',
  async run(ctx) {
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`settings: resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      for (const tab of TABS) {
        await ctx.go(`settings/global?tab=${tab}`)
        await ctx.waitFor(async () => (await ctx.session.findAll(`#settings-panel-${tab}`)).length > 0, `the ${tab} panel`)
        await ctx.sleep(400)
        await ctx.step(`settings: only the ${tab} panel shows at ${label}px`, async () => {
          const shown = await ctx.session.execute(
            `return [...document.querySelectorAll('[id^="settings-panel-"]')].filter((p) => getComputedStyle(p).display !== 'none').map((p) => p.id)`,
          )
          if (shown.length !== 1 || shown[0] !== `settings-panel-${tab}`) throw new Error(`shown: ${shown}`)
        })
        await ctx.check(`settings-${tab}@${label}`)
      }
    }
    await ctx.step('settings: the theme choice changes the theme, and is put back', async () => {
      await ctx.go('settings/global?tab=appearance')
      await ctx.waitFor(async () => (await ctx.session.findAll('#settings-appearance')).length > 0, 'the theme panel')
      const bg = () => ctx.session.execute(`return getComputedStyle(document.querySelector('[data-ui="side-frame"]')).backgroundColor + '|' + document.documentElement.dataset.theme`)
      const before = await bg()
      try {
        await ctx.session.execute(`[...document.querySelectorAll('[aria-labelledby="settings-appearance"] [role="radio"]')].find((r) => r.textContent.includes('深色')).click()`)
        await ctx.sleep(400)
        const after = await bg()
        if (before === after || !after.endsWith('|dark')) throw new Error(`theme ${before} then ${after}`)
        return `${before} to ${after}`
      } finally {
        await ctx.session.execute(`[...document.querySelectorAll('[aria-labelledby="settings-appearance"] [role="radio"]')].find((r) => r.textContent.includes('淺色')).click()`)
        await ctx.sleep(300)
      }
    })
    await ctx.step('settings: the interface scale really scales the new design, and is put back', async () => {
      await ctx.go('settings/global?tab=general')
      await ctx.waitFor(async () => (await ctx.session.findAll('#settings-panel-general [data-ui^="button"]')).length > 0, 'a button')
      const before = await bigButton(ctx)
      await ctx.go('settings/global?tab=appearance')
      await ctx.waitFor(async () => (await ctx.session.findAll('#font-size-extraLarge')).length > 0, 'the scale options')
      try {
        await ctx.session.execute(`document.getElementById('font-size-extraLarge').closest('[role="radio"]').click()`)
        await ctx.sleep(500)
        await ctx.go('settings/global?tab=general')
        await ctx.sleep(400)
        const after = await bigButton(ctx)
        if (!(after > before * 1.1)) throw new Error(`a button was ${before}px and ${after}px at the largest scale`)
        return `${before}px to ${after}px`
      } finally {
        await ctx.go('settings/global?tab=appearance')
        await ctx.sleep(300)
        await ctx.session.execute(`document.getElementById('font-size-default')?.closest('[role="radio"]')?.click()`)
        await ctx.sleep(300)
      }
    })
  },
}
