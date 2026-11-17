// The write page (10a to 10d): the chapter tree, a scene in the editor and in the preview, and the word bar.
// It sits inside the old shell, so 960px is the narrowest it can be measured. Needs a project window.
const WIDTHS = [1400, 960]

export default {
  name: 'write',
  async run(ctx) {
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`write: resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      await ctx.go('write')
      await ctx.waitFor(async () => (await ctx.session.findAll('[role="treeitem"]')).length > 0, 'the chapter tree')
      await ctx.step(`write: a scene opens in the editor at ${label}px`, async () => {
        await ctx.session.execute(`[...document.querySelectorAll('[role="treeitem"]')].find((r) => r.textContent.includes('場景一'))?.click()`)
        await ctx.waitFor(async () => (await ctx.session.findAll('.mt-field')).length > 0, 'the scene editor')
        await ctx.sleep(500)
        const seen = await ctx.session.execute(`return { selected: document.querySelectorAll('[role="treeitem"][aria-selected="true"]').length, modes: document.querySelectorAll('.nl-write__tools [role="radio"]').length, wordbar: !!document.querySelector('.nl-wordbar'), toolbar: !!document.querySelector('[role="toolbar"]') }`)
        if (seen.selected !== 1 || seen.modes < 2 || !seen.wordbar || !seen.toolbar) throw new Error(JSON.stringify(seen))
        return JSON.stringify(seen)
      })
      await ctx.check(`write-editor@${label}`)
      await ctx.step(`write: the preview mode at ${label}px`, async () => {
        await ctx.session.execute(`const radios = [...document.querySelectorAll('.nl-write__tools [role="radio"]')]; radios[radios.length - 1].click()`)
        await ctx.sleep(500)
        const on = await ctx.session.execute(`return document.querySelector('.nl-write__tools [role="radio"][aria-checked="true"]')?.textContent.trim()`)
        return String(on)
      })
      await ctx.check(`write-preview@${label}`)
      await ctx.step(`write: a mention opens its card in the preview at ${label}px`, async () => {
        const clicked = await ctx.session.execute(`const m = document.querySelector('.nl-preview__mention'); m?.click(); return !!m`)
        if (!clicked) return 'no mention in this scene'
        await ctx.waitFor(async () => (await ctx.session.findAll('.nl-preview__card')).length > 0, 'the mention card')
        await ctx.sleep(300)
        return 'card opened'
      })
      await ctx.check(`write-preview-card@${label}`)
      await ctx.step(`write: focus mode covers the page and Escape leaves it at ${label}px`, async () => {
        await ctx.session.execute(`const radios = [...document.querySelectorAll('.nl-write__tools [role="radio"]')]; radios[1].click()`)
        await ctx.waitFor(async () => (await ctx.session.findAll('.nl-focus')).length > 0, 'the focus overlay')
        await ctx.sleep(600)
      })
      await ctx.check(`write-focus@${label}`)
      await ctx.step(`write: leave focus mode at ${label}px`, async () => {
        await ctx.session.execute(`document.querySelector('.nl-focus')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
        await ctx.waitFor(async () => (await ctx.session.findAll('.nl-focus')).length === 0, 'the overlay to close')
      })
      await ctx.step(`write: the history page lists snapshots and compares two at ${label}px`, async () => {
        const hash = (await ctx.hash()).replace(/^#\//, '').replace(/\/history$/, '')
        await ctx.go(`${hash}/history`)
        await ctx.waitFor(async () => (await ctx.session.findAll('.nl-history')).length > 0, 'the history page')
        const press = (text) => ctx.session.execute(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('${text}'))?.click()`)
        const count = () => ctx.session.execute(`return document.querySelectorAll('.snap-item').length`)
        if ((await count()) < 2) {
          await press('建立快照')
          await ctx.sleep(500)
          await press('建立快照')
          await ctx.sleep(700)
        }
        const items = await count()
        if (items >= 2) {
          await ctx.session.execute(`for (const box of [...document.querySelectorAll('.snap-item__pick input')].slice(0, 2)) { box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true })) }`)
          await ctx.waitFor(async () => (await ctx.session.findAll('.snap-compare')).length > 0, 'the comparison')
          await ctx.sleep(400)
        }
        const seen = await ctx.session.execute(`return { items: document.querySelectorAll('.snap-item').length, compare: !!document.querySelector('.snap-compare') }`)
        if (seen.items < 1) throw new Error(JSON.stringify(seen))
        return JSON.stringify(seen)
      })
      await ctx.check(`write-history@${label}`)
      await ctx.go('write')
      await ctx.waitFor(async () => (await ctx.session.findAll('[role="treeitem"]')).length > 0, 'the chapter tree again')
    }
  },
}
