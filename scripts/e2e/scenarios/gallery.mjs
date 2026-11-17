// Opens the development gallery, checks its components in both themes at several widths, and checks the bundled fonts load.
const WIDTHS = [1400, 1000, 960]
const THEMES = ['light', 'dark']
const KINDS = ['button', 'input', 'select', 'slider', 'switch', 'tabs', 'icon', 'icon-button']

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
    await ctx.step('the tabs and the switch work from the keyboard in the real window', async () => {
      const selected = () =>
        ctx.session.execute(
          `const tabs = document.querySelectorAll('section[data-theme="light"] [role="tablist"]')[0].querySelectorAll('[role="tab"]')
           return { selected: [...tabs].findIndex((t) => t.getAttribute('aria-selected') === 'true'), focused: [...tabs].findIndex((t) => t === document.activeElement) }`,
        )
      await ctx.session.execute(`document.querySelectorAll('section[data-theme="light"] [role="tablist"]')[0].querySelector('[role="tab"][aria-selected="true"]').focus()`)
      await ctx.session.press('ArrowRight')
      await ctx.sleep(200)
      const right = await selected()
      if (right.selected !== 1 || right.focused !== 1) throw new Error(`ArrowRight left selected=${right.selected} focused=${right.focused}`)
      await ctx.session.press('ArrowLeft')
      await ctx.sleep(200)
      const left = await selected()
      if (left.selected !== 0 || left.focused !== 0) throw new Error(`ArrowLeft left selected=${left.selected} focused=${left.focused}`)
      const checked = () => ctx.session.execute(`return document.getElementById('light-switch-pulse').checked`)
      await ctx.session.execute(`document.getElementById('light-switch-pulse').focus()`)
      const before = await checked()
      await ctx.session.press(' ')
      await ctx.sleep(200)
      if ((await checked()) === before) throw new Error('Space did not toggle the switch')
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
