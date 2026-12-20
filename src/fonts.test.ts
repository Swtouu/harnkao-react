import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import {
  APP_FONT_FAMILY,
  APP_FONT_STACK,
  APP_FONT_WEIGHTS,
  googleFontsHref,
  printFontStack
} from './fonts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8')
}

describe('fonts — Sarabun tokens', () => {
  it('uses Sarabun as the single app family for Latin and Thai', () => {
    expect(APP_FONT_FAMILY).toBe('Sarabun')
  })

  it('lists the weights the UI actually uses, including regular through bold', () => {
    expect(APP_FONT_WEIGHTS).toEqual([300, 400, 500, 600, 700])
  })

  it('builds a CSS stack that prefers Sarabun and ends in a generic sans-serif', () => {
    expect(APP_FONT_STACK.startsWith(`'${APP_FONT_FAMILY}'`)).toBe(true)
    expect(APP_FONT_STACK).toMatch(/sans-serif$/)
    expect(APP_FONT_STACK).not.toMatch(/DM Sans/)
  })

  it('keeps a print stack that still leads with Sarabun', () => {
    expect(printFontStack()).toContain(`'${APP_FONT_FAMILY}'`)
    expect(printFontStack()).toMatch(/sans-serif$/)
    expect(printFontStack()).not.toMatch(/DM Sans/)
  })
})

describe('fonts — Google Fonts href', () => {
  const href = googleFontsHref()

  it('loads from the CSS2 endpoint over https', () => {
    expect(href.startsWith('https://fonts.googleapis.com/css2?')).toBe(true)
  })

  it('requests Sarabun, not the previous DM Sans family', () => {
    expect(href).toContain('family=Sarabun:')
    expect(href).not.toContain('DM+Sans')
    expect(href).not.toContain('DM%20Sans')
  })

  it('asks for every declared weight so Thai and Latin share the same faces', () => {
    for (const w of APP_FONT_WEIGHTS) {
      expect(href).toContain(String(w))
    }
  })

  it('uses display=swap so text stays visible while Sarabun loads', () => {
    expect(href).toContain('display=swap')
  })

  it('does not pin a latin-only subset, so Thai glyphs are included', () => {
    expect(href).not.toMatch(/subset=latin/)
    expect(href).not.toMatch(/text=/)
  })
})

describe('fonts — wired into the app shell, CSS, print export, and PWA cache', () => {
  it('index.html preconnects Google Fonts and loads the Sarabun stylesheet', () => {
    const html = read('index.html')
    expect(html).toContain('https://fonts.googleapis.com')
    expect(html).toContain('https://fonts.gstatic.com')
    expect(html).toContain(googleFontsHref())
    expect(html).not.toContain('DM+Sans')
    expect(html).not.toContain('DM Sans')
  })

  it('index.css sets body to the Sarabun stack', () => {
    const css = read('src/index.css')
    expect(css).toMatch(new RegExp(`body\\s*\\{[^}]*font-family:\\s*${APP_FONT_STACK.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
    expect(css).not.toContain('DM Sans')
  })

  it('leaves monospace fields on monospace so IDs stay aligned', () => {
    const css = read('src/index.css')
    expect(css).toMatch(/font-family:\s*monospace/)
  })

  it('export PDF/print HTML loads Sarabun and does not fall back to DM Sans', () => {
    const src = read('src/services/exportService.ts')
    expect(src).toContain('googleFontsHref')
    expect(src).toContain('printFontStack')
    expect(src).not.toContain('DM Sans')
    expect(src).not.toContain('DM+Sans')
  })

  it('PWA runtime cache still stores Google Fonts CSS and files for offline Thai text', () => {
    const vite = read('vite.config.ts')
    expect(vite).toMatch(/fonts\\\.\(googleapis\|gstatic\)\\\.com/)
    expect(vite).toContain("cacheName: 'harnkao-fonts'")
    expect(vite).toContain('StaleWhileRevalidate')
  })
})
