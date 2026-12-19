/** App typeface: Sarabun covers Latin and Thai, so receipt names and UI share one family. */
export const APP_FONT_FAMILY = 'Sarabun'

export const APP_FONT_WEIGHTS = [300, 400, 500, 600, 700] as const

export const APP_FONT_STACK = `'${APP_FONT_FAMILY}', 'Segoe UI', system-ui, sans-serif`

export function printFontStack(): string {
  return `'${APP_FONT_FAMILY}', system-ui, sans-serif`
}

/** Google Fonts CSS2 URL. No subset=latin — the CSS response includes Thai unicode-range faces. */
export function googleFontsHref(): string {
  const weights = APP_FONT_WEIGHTS.join(';')
  return `https://fonts.googleapis.com/css2?family=${APP_FONT_FAMILY}:wght@${weights}&display=swap`
}
