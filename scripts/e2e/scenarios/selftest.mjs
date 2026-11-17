// Proves the layout checks work in the real window: injects an outside element and a wrapping button, expects both flagged.
const HOST = '__selftest'
const HOST2 = '__selftest2'

export default {
  name: 'selftest',
  async run(ctx) {
    const { session } = ctx
    const remove = () => session.execute(`document.getElementById('${HOST}')?.remove(); document.getElementById('${HOST2}')?.remove()`)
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
    await ctx.step('overlap and same-kind checks flag injected faults and ignore declared layering', async () => {
      await session.execute(
        `const host = document.createElement('div')
         host.id = '${HOST2}'
         host.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none'
         const put = (tag, css, text, attrs = {}) => {
           const el = document.createElement(tag)
           el.style.cssText = 'position:absolute;box-sizing:border-box;pointer-events:auto;white-space:nowrap;' + css
           if (text) el.textContent = text
           for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
           host.append(el)
         }
         put('div', 'left:500px;top:300px', 'selftest-collide-a text')
         put('div', 'left:520px;top:304px', 'selftest-collide-b text')
         put('button', 'left:500px;top:400px', 'selftest-layered-host')
         put('span', 'left:520px;top:402px', '!!', { 'data-layered': '' })
         put('button', 'left:500px;top:480px;width:140px;height:32px', 'selftest-covered')
         put('div', 'left:500px;top:480px;width:140px;height:32px;background:rgb(232,72,58)', '')
         put('button', 'left:700px;top:480px;width:140px;height:32px', 'selftest-hitarea')
         put('div', 'left:700px;top:480px;width:140px;height:32px', '')
         put('div', 'left:500px;top:640px;white-space:nowrap', 'selftest-visible-under-hidden')
         put('div', 'left:500px;top:640px;opacity:0', '')
         host.lastChild.innerHTML = '<span>selftest-faded-ancestor</span>'
         put('div', 'left:1100px;top:600px;width:200px;height:40px;overflow:auto', '')
         host.lastChild.innerHTML = '<div style="height:240px;padding-top:80px">selftest-scrolled-away</div>'
         put('div', 'left:1100px;top:684px', 'selftest-below-scroller')
         put('details', 'left:900px;top:300px', '', { open: '' })
         host.lastChild.innerHTML = '<summary>selftest-summary</summary><div style="padding-top:8px">selftest-in-closed-details</div>'
         put('div', 'left:900px;top:326px', 'selftest-under-closed-details')
         put('button', 'left:500px;top:560px;height:32px', 'selftest-kind-a', { 'data-ui': 'button:selftest' })
         put('button', 'left:660px;top:560px;height:32px', 'selftest-kind-b', { 'data-ui': 'button:selftest' })
         put('button', 'left:820px;top:560px;height:48px', 'selftest-kind-odd', { 'data-ui': 'button:selftest' })
         document.body.append(host)
         host.querySelector('details').open = false`,
      )
      try {
        const { faults } = await ctx.measure()
        const some = (check, ...parts) => faults.some((f) => f.check === check && parts.every((p) => f.id.includes(p)))
        if (!some('overlap', 'selftest-collide-a', 'selftest-collide-b')) throw new Error('colliding text was not flagged')
        if (faults.some((f) => f.check === 'overlap' && f.id.includes('selftest-layered-host'))) throw new Error('a declared layered badge was flagged')
        if (!faults.some((f) => f.check === 'overlap' && f.id.includes('selftest-covered') && f.detail.includes('covered by'))) throw new Error('a covered control was not flagged')
        if (faults.some((f) => f.check === 'overlap' && f.id.includes('selftest-hitarea'))) throw new Error('an invisible hit area was flagged as covering a control')
        if (faults.some((f) => f.check === 'overlap' && f.id.includes('selftest-faded-ancestor'))) throw new Error('text with a transparent look was flagged')
        if (faults.some((f) => f.check === 'overlap' && f.id.includes('selftest-scrolled-away'))) throw new Error('text scrolled out of a scroll box was flagged')
        if (faults.some((f) => f.check === 'overlap' && f.id.includes('selftest-in-closed-details'))) throw new Error('text inside a closed details was flagged')
        if (!some('same-kind', 'selftest-kind-odd')) throw new Error('the odd component of one kind was not flagged')
        if (some('same-kind', 'selftest-kind-a') || some('same-kind', 'selftest-kind-b')) throw new Error('a matching component was flagged')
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
