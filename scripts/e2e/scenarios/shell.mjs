import { foldLevel } from '../../../src/ui/shellFold.ts'

// Resizes the shared-layout page from full width down to the lowest width the test window allows.
// At each step the shell must fold exactly as its rule says, and a folded region must be reachable by its button.
const WIDTHS = [1400, 1200, 1000, 880, 760, 640, 520]

const regionVisible = (ctx, theme, region) =>
  ctx.session.execute(
    `const el = document.querySelector('section[data-theme="${theme}"] [data-region="${region}"]')
     return !!el && getComputedStyle(el).display !== 'none'`,
  )

export default {
  name: 'shell',
  async run(ctx) {
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      await ctx.go('dev/ui/shell')
      await ctx.waitFor(async () => (await ctx.session.findAll('[data-ui="shell"]')).length === 2, 'both shells')
      await ctx.sleep(500)
      await ctx.step(`the shell folds as its rule says at ${label}px`, async () => {
        const seen = []
        for (const theme of ['light', 'dark']) {
          const info = await ctx.session.execute(
            `const shell = document.querySelector('section[data-theme="${theme}"] [data-ui="shell"]')
             return { width: shell.clientWidth, fold: shell.dataset.fold, toggles: shell.querySelectorAll('[data-ui="shell-toggle"]').length }`,
          )
          const expected = foldLevel(info.width)
          if (info.fold !== expected) throw new Error(`${theme}: ${info.width}px wide folded "${info.fold}", the rule says "${expected}"`)
          const wantToggles = expected === 'none' ? 0 : expected === 'inspector' ? 1 : 2
          if (info.toggles !== wantToggles) throw new Error(`${theme}: ${info.toggles} fold buttons, expected ${wantToggles}`)
          const sidebar = await regionVisible(ctx, theme, 'sidebar')
          const inspector = await regionVisible(ctx, theme, 'inspector')
          if (sidebar !== (expected !== 'sidebars')) throw new Error(`${theme}: sidebar visible=${sidebar} at fold "${expected}"`)
          if (inspector !== (expected === 'none')) throw new Error(`${theme}: inspector visible=${inspector} at fold "${expected}"`)
          seen.push(`${theme} ${info.width}px ${expected}`)
        }
        return seen.join(', ')
      })
      await ctx.check(`shell@${label}`)
      const narrow = foldLevel(Number(label) - 50) !== 'none'
      if (narrow) {
        // The folded inspector still opens, and then it is laid over the main area on purpose.
        await ctx.step(`the folded inspector opens at ${label}px`, async () => {
          await ctx.session.execute(
            `document.querySelector('section[data-theme="light"] [data-ui="shell"] [data-ui="shell-toggle"]:last-of-type').click()`,
          )
          await ctx.sleep(300)
          const open = await ctx.session.execute(
            `const el = document.querySelector('section[data-theme="light"] [data-region="inspector"]')
             return { shown: getComputedStyle(el).display !== 'none', layered: el.hasAttribute('data-layered') }`,
          )
          if (!open.shown || !open.layered) throw new Error(`after the click: shown=${open.shown} layered=${open.layered}`)
        })
        await ctx.check(`shell-open@${label}`)
        // Close it again, so the next width starts from the same state.
        await ctx.step(`the same button closes it again at ${label}px`, async () => {
          await ctx.session.execute(
            `document.querySelector('section[data-theme="light"] [data-ui="shell"] [data-ui="shell-toggle"]:last-of-type').click()`,
          )
          await ctx.sleep(300)
          if (await regionVisible(ctx, 'light', 'inspector')) throw new Error('the inspector stayed open after the second click')
        })
      }
    }
  },
}
