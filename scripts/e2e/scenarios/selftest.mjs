// Proves the layout checks work in the real window: injects an outside element and a wrapping button, expects both flagged.
const HOST = '__selftest'

export default {
  name: 'selftest',
  async run(ctx) {
    const { session } = ctx
    const remove = () => session.execute(`document.getElementById('${HOST}')?.remove()`)
    await ctx.step('layout checks flag an injected outside element and wrapping button, and ignore screen-reader-only text content inside a scrolling box and labels cut by a pannable viewport', async () => {
      await session.execute(
        `const host = document.createElement('div')
         host.id = '${HOST}'
         host.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none'
         const wide = document.createElement('div')
         wide.textContent = 'selftest-outside'
         wide.style.cssText = 'position:absolute;top:10px;width:200px;height:24px;left:' + (document.documentElement.clientWidth - 20) + 'px'
         const btn = document.createElement('button')
         btn.textContent = 'selftest-wrap this label is far too long for the box'
         btn.style.cssText = 'position:absolute;left:10px;top:60px;width:50px;white-space:normal'
         const quiet = document.createElement('button')
         quiet.textContent = 'selftest-sr'
         quiet.style.cssText = 'position:absolute;left:10px;top:120px'
         const hidden = document.createElement('span')
         hidden.textContent = 'screen reader only'
         hidden.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)'
         quiet.append(hidden)
         const scroller = document.createElement('div')
         scroller.style.cssText = 'position:absolute;left:10px;top:200px;width:100px;height:40px;overflow:auto;white-space:nowrap'
         const far = document.createElement('button')
         far.textContent = 'selftest-scroll'
         far.style.cssText = 'margin-left:300px'
         scroller.append(far)
         const pan = document.createElement('div')
         pan.dataset.pannable = ''
         pan.style.cssText = 'position:absolute;left:200px;top:200px;width:60px;height:40px;overflow:hidden'
         const cut = document.createElement('span')
         cut.textContent = 'selftest-pan-label'
         cut.style.cssText = 'position:absolute;left:30px;top:0;white-space:nowrap'
         pan.append(cut)
         host.append(wide, btn, quiet, scroller, pan)
         document.body.append(host)`,
      )
      try {
        const { faults } = await ctx.measure()
        const hit = (check, text) => faults.some((f) => f.check === check && f.id.includes(text))
        if (!hit('outside', 'selftest-outside')) throw new Error('the outside element was not flagged')
        if (!hit('wrap', 'selftest-wrap')) throw new Error('the wrapping button was not flagged')
        if (hit('outside', 'selftest-scroll')) throw new Error('a button inside a scrolling box was flagged as outside')
        if (hit('outside', 'selftest-pan-label')) throw new Error('a label cut by a pannable viewport was flagged as outside')
        if (hit('wrap', 'selftest-sr')) throw new Error('screen-reader-only text was flagged as a wrap')
      } finally {
        await remove()
      }
    })
    await ctx.step('the injected elements are gone', async () => {
      const { faults } = await ctx.measure()
      if (faults.some((f) => f.id.includes('selftest'))) throw new Error('injected elements are still flagged')
    })
  },
}
