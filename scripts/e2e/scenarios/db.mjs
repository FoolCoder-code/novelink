// The database frame (09d), the slot designer (09g) and the relations table (09f): the type sidebar, the entry list in its three views, the version switch and the designer.
// It sits inside the old shell, so 960px is the narrowest it can be measured. A type's entry page is measured in 09e.
const WIDTHS = [1400, 960]

export default {
  name: 'db',
  async run(ctx) {
    // Needs a project window; the pages scenario opened one. A group window left by an earlier scenario would not do.
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`db: resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      await ctx.go('db')
      await ctx.waitFor(async () => (await ctx.session.findAll('.dbs')).length > 0, 'the type sidebar')
      await ctx.step(`db: the sidebar lists the types and offers the version switch at ${label}px`, async () => {
        const seen = await ctx.session.execute(`return { rows: document.querySelectorAll('.dbs__row').length, active: !!document.querySelector('.dbs__row[aria-current="page"]'), version: !!document.querySelector('.vs-seg') }`)
        if (seen.rows < 2) throw new Error(`only ${seen.rows} type rows`)
        return `${seen.rows} types, version switch ${seen.version}`
      })
      await ctx.check(`db-empty@${label}`)
      await ctx.session.execute(`document.querySelector('.dbs__row')?.click()`)
      await ctx.waitFor(async () => (await ctx.session.findAll('.el__title')).length > 0, 'the entry list')
      await ctx.sleep(400)
      await ctx.check(`db-list@${label}`)
      for (const [index, tag] of [[1, 'view-2'], [2, 'view-3'], [0, 'view-1']]) {
        await ctx.step(`db: the ${tag} view of the entries at ${label}px`, async () => {
          const found = await ctx.session.execute(`const b = document.querySelectorAll('.el .ui-vb__seg-item')[${index}]; if (!b) return false; b.click(); return true`)
          if (!found) throw new Error(`no ${tag} button`)
          await ctx.sleep(300)
        })
        await ctx.check(`db-${tag}@${label}`)
      }
      await ctx.step(`db: the slot designer opens for the type and a field can be chosen at ${label}px`, async () => {
        await ctx.session.execute(`[...document.querySelectorAll('.dbs__foot button')].find((b) => b.textContent.includes('欄位設計') || b.textContent.includes('Slots'))?.click()`)
        await ctx.waitFor(async () => (await ctx.session.findAll('.dsv .st__table')).length > 0, 'the slot table')
        await ctx.session.execute(`document.querySelector('.st__table tbody tr')?.click()`)
        await ctx.sleep(300)
        const seen = await ctx.session.execute(`return { rows: document.querySelectorAll('.st__table tbody tr').length, inspector: !!document.querySelector('.si__title') }`)
        if (seen.rows < 1 || !seen.inspector) throw new Error(JSON.stringify(seen))
      })
      await ctx.check(`db-slots@${label}`)
      await ctx.step(`db: back to the entry list at ${label}px`, async () => {
        await ctx.session.execute(`[...document.querySelectorAll('.dbs__foot button')].find((b) => b.textContent.includes('欄位設計') || b.textContent.includes('Slots'))?.click()`)
        await ctx.waitFor(async () => (await ctx.session.findAll('.el__title')).length > 0, 'the entry list again')
      })
      await ctx.step(`db: the relations table of an entry at ${label}px`, async () => {
        await ctx.session.execute(`const row = [...document.querySelectorAll('.el__row')].find((r) => r.textContent.includes('蘇晴')) ?? document.querySelector('.el__row'); row?.click()`)
        await ctx.sleep(500)
        const hash = await ctx.hash()
        await ctx.go(hash.replace(/^#\//, '').replace(/\/(relations|appearances)$/, '') + '/relations')
        await ctx.waitFor(async () => (await ctx.session.findAll('.rt__table')).length > 0, 'the relations table')
        await ctx.sleep(300)
        const seen = await ctx.session.execute(`return { rows: document.querySelectorAll('.rt__table tbody tr').length, form: !!document.querySelector('form.rt__form'), switches: document.querySelectorAll('.rt__table input[role="switch"]').length }`)
        if (seen.rows < 1 || !seen.form) throw new Error(JSON.stringify(seen))
        return JSON.stringify(seen)
      })
      await ctx.check(`db-relations@${label}`)
      await ctx.step(`db: the profile of an entry at ${label}px`, async () => {
        const base = (await ctx.hash()).replace(/^#\//, '').replace(/\/relations$/, '')
        await ctx.go(base)
        await ctx.waitFor(async () => (await ctx.session.findAll('.dbe-entry__identity')).length > 0, 'the entry profile')
        await ctx.sleep(300)
        const seen = await ctx.session.execute(`return { tabs: document.querySelectorAll('[data-ui="tab-link"]').length, current: document.querySelector('[data-ui="tab-link"][aria-current="page"]')?.textContent.trim(), fields: document.querySelectorAll('.dbe-entry__cell').length, save: !!document.querySelector('[data-ui="button:primary"]') }`)
        if (seen.tabs !== 3 || !seen.save || seen.fields < 1) throw new Error(JSON.stringify(seen))
        return JSON.stringify(seen)
      })
      await ctx.check(`db-entry@${label}`)
      await ctx.step(`db: the appearances of an entry at ${label}px`, async () => {
        const base = (await ctx.hash()).replace(/^#\//, '')
        await ctx.go(base + '/appearances')
        await ctx.waitFor(async () => (await ctx.session.findAll('.da')).length > 0, 'the appearances page')
        await ctx.sleep(300)
      })
      await ctx.check(`db-appearances@${label}`)
      await ctx.step(`db: the new type page at ${label}px`, async () => {
        await ctx.go('db/new-type')
        await ctx.waitFor(async () => (await ctx.session.findAll('#nt-name')).length > 0, 'the new type page')
        await ctx.session.execute(`[...document.querySelectorAll('[role="radio"]')].find((b) => b.textContent.includes('自訂'))?.click()`)
        await ctx.sleep(300)
        const seen = await ctx.session.execute(`return { shapes: document.querySelectorAll('[aria-labelledby="nt-shape"] [role="radio"]').length, colors: document.querySelectorAll('[aria-labelledby="nt-color"] [role="radio"]').length, picker: !!document.querySelector('[data-ui="color-input"]'), sidebar: !!document.querySelector('.dbs') }`)
        if (seen.shapes !== 5 || seen.colors !== 6 || !seen.picker || !seen.sidebar) throw new Error(JSON.stringify(seen))
        return JSON.stringify(seen)
      })
      await ctx.check(`db-new-type@${label}`)
      await ctx.go('db')
      await ctx.waitFor(async () => (await ctx.session.findAll('.dbs')).length > 0, 'the sidebar again')
      await ctx.step(`db: a context menu opens on a type row inside the window at ${label}px`, async () => {
        const menu = await ctx.session.execute(`const row = document.querySelector('.dbs li'); const r = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 })); return new Promise((res) => setTimeout(() => { const m = document.querySelector('[data-ui="context-menu"]'); if (!m) return res(null); const b = m.getBoundingClientRect(); res({ left: b.left, right: b.right, bottom: b.bottom, w: innerWidth, h: innerHeight }) }, 250))`)
        if (!menu) throw new Error('no context menu')
        if (menu.left < 0 || menu.right > menu.w || menu.bottom > menu.h) throw new Error(JSON.stringify(menu))
        await ctx.session.execute(`document.querySelector('[data-ui="context-menu"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
      })
    }
  },
}
