import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8')

/** Declarations of every CSS rule whose selector contains the given text. */
function declarationsOf(css: string, selector: string): string[] {
  return [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => m[1]!.includes(selector))
    .map((m) => m[2]!)
}

describe('editor prose reads the editor font size variables', () => {
  it('MentionTextarea prose uses --editor-font-size and --editor-line-height', () => {
    const decls = declarationsOf(read('components/MentionTextarea.vue'), '.mt-field.is-prose .mt-mirror')
    expect(decls.join('\n')).toMatch(/font-size:\s*var\(--editor-font-size,\s*17px\)/)
    expect(decls.join('\n')).toMatch(/line-height:\s*var\(--editor-line-height,\s*30px\)/)
  })

  it('focus mode uses --editor-focus-font-size and --editor-focus-line-height', () => {
    const decls = declarationsOf(read('components/write/FocusView.vue'), '.mt-field.is-prose .mt-mirror')
    expect(decls.join('\n')).toMatch(/font-size:\s*var\(--editor-focus-font-size,\s*19px\)/)
    expect(decls.join('\n')).toMatch(/line-height:\s*var\(--editor-focus-line-height,\s*34px\)/)
  })

  it('the scene preview reads the same prose variables as the editor', () => {
    const decls = declarationsOf(read('components/write/ScenePreview.vue'), 'nl-preview__text')
    expect(decls.join('\n')).toMatch(/font-size:\s*var\(--editor-font-size,\s*17px\)/)
    expect(decls.join('\n')).toMatch(/line-height:\s*var\(--editor-line-height,\s*30px\)/)
  })

  it('indents the first line of every paragraph by --editor-indent, in the editor and the preview', () => {
    const editor = read('components/MentionTextarea.vue')
    expect(editor).toMatch(/@supports \(text-indent: 1em each-line\)[^@]*\.mt-field\.is-prose \.mt-mirror[^}]*text-indent:\s*var\(--editor-indent,\s*0px\) each-line/)
    const preview = declarationsOf(read('components/write/ScenePreview.vue'), '.nl-preview__line')
    expect(preview.join('\n')).toMatch(/text-indent:\s*var\(--editor-indent,\s*0px\)/)
  })

  it('MentionTextarea keeps its other metrics', () => {
    const decls = declarationsOf(read('components/MentionTextarea.vue'), '.mt-mirror')
    expect(decls.join('\n')).toMatch(/font-size:\s*14px;\s*line-height:\s*1\.5;/)
  })
})
