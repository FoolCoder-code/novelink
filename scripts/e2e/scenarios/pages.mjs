// Opens the fixture project and checks the overview, timeline and settings pages at several window widths.
const ROUTES = ['overview', 'timeline', 'settings/global']
// The old pages keep the product's own minimum of 960; the new shell is checked narrower in the shell scenario.
const WIDTHS = [1400, 1200, 1000, 960]

export default {
  name: 'pages',
  async run(ctx) {
    const opened = await ctx.step('open the fixture project', async () => {
      await ctx.go('projects')
      await ctx.waitFor(() => ctx.bodyHas(ctx.fixture.project), `"${ctx.fixture.project}" in the list`)
      await ctx.click(ctx.fixture.project, 'button')
      await ctx.waitFor(async () => (await ctx.hash()).startsWith('#/overview'), 'the overview route')
    })
    if (!opened) return
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      for (const route of ROUTES) {
        const arrived = await ctx.step(`open ${route} at ${label}px`, async () => {
          await ctx.go(route)
          await ctx.sleep(500)
        })
        if (arrived) await ctx.check(`${route.replace('/', '-')}@${label}`)
      }
    }
  },
}
