// Project and group settings pages built from the shared set (tickets 08d and 08e): the General and Metadata pages and the group members.
// The calendar pages (08h) are measured here too.
// The page sits inside the old shell, so 960px is the narrowest it can be measured. This scenario ends in a group
// window, so it must run last.
const WIDTHS = [1400, 960]

export default {
  name: 'settings-scopes',
  async run(ctx) {
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`settings scopes: resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      await ctx.go('settings/project/general')
      await ctx.waitFor(async () => (await ctx.session.findAll('#general-name')).length > 0, 'the project general form')
      await ctx.step(`settings scopes: the project frame names its sections at ${label}px`, async () => {
        const links = await ctx.session.execute(`return [...document.querySelectorAll('[data-ui="side-frame-nav"] > [data-ui="side-links"] a')].map((a) => a.getAttribute('href') + (a.getAttribute('aria-current') ? '*' : ''))`)
        if (links.length !== 3 || !links.includes('#/settings/project/general*')) throw new Error(`links: ${links}`)
      })
      await ctx.check(`project-general@${label}`)
      await ctx.go('settings/project/metadata')
      await ctx.waitFor(async () => (await ctx.session.findAll('#meta-title')).length > 0, 'the metadata form')
      await ctx.step(`settings scopes: a subject can be added and removed at ${label}px`, async () => {
        await ctx.type('#meta-subject-input', '港口')
        await ctx.session.execute(`document.getElementById('meta-subject-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`)
        await ctx.sleep(300)
        const tags = () => ctx.session.execute(`return [...document.querySelectorAll('[data-ui="tag"]')].map((t) => t.textContent.trim())`)
        if (!(await tags()).includes('港口')) throw new Error('the subject was not added')
        await ctx.click('移除 港口', 'button')
        await ctx.sleep(300)
        if ((await tags()).includes('港口')) throw new Error('the subject was not removed')
      })
      await ctx.check(`project-metadata@${label}`)
      await ctx.go('settings/project')
      await ctx.waitFor(async () => (await ctx.session.findAll('#calendar-list-title')).length > 0, 'the calendar list')
      await ctx.step(`settings scopes: a ruleset can be selected for a date test at ${label}px`, async () => {
        await ctx.session.execute(`document.querySelector('.nl-ruleset-card button')?.click()`)
        await ctx.sleep(300)
        const form = await ctx.session.execute(`return !!document.getElementById('tester-year')`)
        if (!form) throw new Error('the date tester did not open')
      })
      await ctx.check(`project-calendar@${label}`)
    }
    // A group window: open it from the projects page, as a person would.
    await ctx.step('settings scopes: open the group from the projects page', async () => {
      await ctx.go('projects')
      await ctx.waitFor(() => ctx.bodyHas('GROUP'), 'a group header')
      await ctx.session.execute(`[...document.querySelectorAll('header.gh button')].find((b) => b.textContent.trim() === '設定' || b.textContent.trim().startsWith('設定 '))?.click()`)
      await ctx.waitFor(async () => (await ctx.hash()).startsWith('#/group/settings'), 'the group settings route')
    })
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`settings scopes: group, resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      for (const page of ['general', 'members']) {
        await ctx.go(`group/settings/${page}`)
        await ctx.sleep(600)
        await ctx.check(`group-${page}@${label}`)
      }
      await ctx.go('group/settings')
      await ctx.waitFor(async () => (await ctx.session.findAll('#calendar-list-title')).length > 0, 'the group calendar list')
      await ctx.check(`group-calendar@${label}`)
    }
  },
}
