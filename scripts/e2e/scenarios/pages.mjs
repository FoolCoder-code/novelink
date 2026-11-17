// Opens the fixture project and checks the overview, timeline and settings pages at several window widths.
const ROUTES = ['overview', 'timeline', 'write', 'settings/global']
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
    // The overview is built from the shared components. This catches a build that lost the new design's tokens,
    // which the geometry checks cannot see.
    await ctx.step('the overview wears the new design in the real app', async () => {
      await ctx.waitFor(async () => (await ctx.session.findAll('[data-ui="stat"]')).length > 0, 'the overview figures')
      const seen = await ctx.session.execute(
        `const root = getComputedStyle(document.documentElement)
         const page = document.querySelector('[data-ui="page"]')
         const probe = document.createElement('div'); probe.style.background = 'var(--cat-bg)'; document.body.appendChild(probe)
         const want = getComputedStyle(probe).backgroundColor; probe.remove()
         const count = (kind) => document.querySelectorAll('[data-ui="' + kind + '"]').length
         return { ink: root.getPropertyValue('--cat-ink').trim(), bg: getComputedStyle(page).backgroundColor, want,
                  stat: count('stat'), meter: count('meter'), row: count('row') + count('row:meter'), shape: count('shape'), disclosure: count('disclosure') }`,
      )
      if (!seen.ink) throw new Error('--cat-ink is empty: the new design tokens did not load')
      if (seen.bg !== seen.want) throw new Error(`the page background is ${seen.bg}, the theme background is ${seen.want}`)
      for (const kind of ['stat', 'meter', 'row', 'shape', 'disclosure']) {
        if (seen[kind] === 0) throw new Error(`no ${kind} on the overview; it measured an empty page`)
      }
      return `stats ${seen.stat}, meters ${seen.meter}, rows ${seen.row}, shapes ${seen.shape}, disclosures ${seen.disclosure}`
    })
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
