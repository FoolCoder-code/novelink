// Opens the development gallery, checks its components in both themes at several widths, and checks the bundled fonts load.
const WIDTHS = [1400, 1000, 960]
const THEMES = ['light', 'dark']
const KINDS = ['button', 'input', 'select', 'slider']

export default {
  name: 'gallery',
  async run(ctx) {
    const opened = await ctx.step('open the gallery', async () => {
      await ctx.go('dev/ui')
      await ctx.waitFor(async () => (await ctx.session.findAll('[data-ui]')).length > 0, 'gallery components')
      const found = []
      for (const theme of THEMES) {
        for (const kind of KINDS) {
          const count = (await ctx.session.findAll(`section[data-theme="${theme}"] [data-ui^="${kind}"]`)).length
          if (count === 0) throw new Error(`no ${kind} in the ${theme} theme`)
          found.push(`${theme} ${kind} ${count}`)
        }
      }
      return found.join(', ')
    })
    if (!opened) return
    await ctx.step('the bundled fonts load', async () => {
      const loaded = await ctx.session.executeAsync(
        `const done = arguments[arguments.length - 1]
         Promise.all([document.fonts.load('14px "Noto Sans TC"', '字'), document.fonts.load('14px "Departure Mono"', '0')])
           .then(() => done([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, ''))))
           .catch((e) => done({ error: String(e) }))`,
      )
      if (loaded.error) throw new Error(loaded.error)
      for (const family of ['Noto Sans TC', 'Departure Mono']) {
        if (!loaded.includes(family)) throw new Error(`${family} did not load; loaded: ${[...new Set(loaded)].join(', ')}`)
      }
    })
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      await ctx.go('dev/ui')
      await ctx.sleep(500)
      await ctx.check(`gallery@${label}`)
    }
  },
}
