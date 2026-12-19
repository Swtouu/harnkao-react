// Cloud OCR (opentyphoon.ai via /api/ocr) is the primary path; Tesseract.js is the
// in-browser fallback when the cloud is unavailable.
import type { Category } from '../models'

type TesseractRecognizeFn = (image: File, langs: string) => Promise<{ data: { text: string } }>
type WinWithTesseract = Window & { Tesseract?: { recognize: TesseractRecognizeFn } }

async function loadTesseract(): Promise<{ recognize: TesseractRecognizeFn }> {
  const w = window as WinWithTesseract
  if (w.Tesseract) return w.Tesseract
  await new Promise<void>((res, rej) => {
    const s = document.createElement('script')
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
    s.onload = () => res()
    s.onerror = rej
    document.head.appendChild(s)
  })
  const t = (window as WinWithTesseract).Tesseract
  if (!t) throw new Error('Tesseract failed to load')
  return t
}

// Thai month abbreviations as printed on bank-app slips, e.g. "17 ก.ค. 2569" — dots are part of the token
const THAI_MONTHS: Record<string, string> = {
  'ม.ค.': '01', 'ก.พ.': '02', 'มี.ค.': '03', 'เม.ย.': '04', 'พ.ค.': '05', 'มิ.ย.': '06',
  'ก.ค.': '07', 'ส.ค.': '08', 'ก.ย.': '09', 'ต.ค.': '10', 'พ.ย.': '11', 'ธ.ค.': '12'
}
const THAI_MONTH_PATTERN = Object.keys(THAI_MONTHS).map(m => m.replace(/\./g, '\\.')).join('|')
// English month abbreviations — used (not a generic [A-Za-z]{3,9}) so a "<word> <2-digit-number>"
// line like "Amount 85" can't be misread as a 2-digit-year date and have its number blanked out
const ENGLISH_MONTH_PATTERN = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec'

// Total-label wording (English/Thai, incl. bare "จำนวน" on bank slips where the value stacks on the next line).
// "โอนเงิน" deliberately excluded — it also appears in status text like "โอนเงินสำเร็จ" (no amount), misdirecting the next-line fallback.
const TOTAL_LINE = /\b(grand\s*total|total\s*due|amount\s*due|net\s*total|total\s*amount|balance\s*due|total)\b|รวม|ยอดรวม|ยอดสุทธิ|จำนวนเงิน|จำนวน|ยอดโอน|ยอดเงิน/i
const NUMBER = /\d[\d,]*\.\d{2}|\d[\d,]*/g
const DECIMAL_NUMBER = /\d[\d,]*\.\d{2}\b/g
// Trip expenses are never 9+ digit baht amounts — this bound exists solely to reject bank
// account/reference numbers (routinely 10-18 digits) from the numeric fallbacks below.
const MAX_AMOUNT_DIGITS = 9

// Every date shape parseDate() understands — used to blank out dates before amount extraction so a
// dotted/sliced date (e.g. "17.07.2569") can't be misread as a decimal amount ("17.07")
const DATE_LIKE_PATTERNS = [
  new RegExp(`\\b\\d{1,2}\\s*(?:${THAI_MONTH_PATTERN})\\s*\\d{2,4}\\b`, 'g'),
  /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g,
  /\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g,
  /\b\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}\b/g,
  /\b[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}\b/g,
  new RegExp(`\\b\\d{1,2}\\s+(?:${ENGLISH_MONTH_PATTERN})[a-z]*\\s+\\d{2}\\b`, 'gi')
]

function stripDates(text: string): string {
  return DATE_LIKE_PATTERNS.reduce(
    (acc, re) => acc.replace(re, m => ' '.repeat(m.length)),
    text
  )
}

function plausibleAmounts(matches: RegExpMatchArray | null): number[] {
  if (!matches?.length) return []
  return matches
    .filter(n => n.replace(/[,.]/g, '').length <= MAX_AMOUNT_DIGITS)
    .map(n => parseFloat(n.replace(/,/g, '')))
    .filter(n => !Number.isNaN(n))
}

function parseAmount(text: string): string | null {
  const clean = stripDates(text)
  const lines = clean.split('\n').map(l => l.trim()).filter(Boolean)

  // Prefer the last line that reads like a total — receipts print the grand total near the bottom
  for (let i = lines.length - 1; i >= 0; i--) {
    if (TOTAL_LINE.test(lines[i])) {
      const nums = plausibleAmounts(lines[i].match(NUMBER))
      if (nums.length) return nums[nums.length - 1].toFixed(2)
      // Thai bank-slip apps often stack the label and its value on separate lines
      const nextNums = plausibleAmounts(lines[i + 1]?.match(NUMBER) ?? null)
      if (nextNums.length) return nextNums[nextNums.length - 1].toFixed(2)
    }
  }

  // Fallback: largest decimal (X.XX) figure — bank slips print account/reference numbers as bare
  // integers with no decimal point, so restricting to decimals avoids picking those over the amount
  const decimals = plausibleAmounts(clean.match(DECIMAL_NUMBER))
  if (decimals.length) return Math.max(...decimals).toFixed(2)

  // Last resort: largest number anywhere on the receipt
  const all = plausibleAmounts(clean.match(NUMBER))
  if (!all.length) return null
  return Math.max(...all).toFixed(2)
}

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
}

function pad(n: string): string {
  return n.padStart(2, '0')
}

// Thai receipts print the Buddhist Era year (CE + 543) — BE years for 2020s-2030s fall in the 2560s-2580s
function beToCe(year: string): string {
  const y = parseInt(year, 10)
  return y >= 2400 ? String(y - 543) : year
}

function parseDate(text: string): string | null {
  // "17 ก.ค. 2569" / "17 ก.ค. 69" — Thai month abbreviation, 4-digit or 2-digit Buddhist year
  let m = text.match(new RegExp(`\\b(\\d{1,2})\\s*(${THAI_MONTH_PATTERN})\\s*(\\d{2,4})\\b`))
  if (m) {
    const mon = THAI_MONTHS[m[2]]
    const year = m[3].length === 2 ? `25${m[3]}` : m[3]
    if (mon) return `${beToCe(year)}-${mon}-${pad(m[1])}`
  }

  // YYYY-MM-DD or YYYY/MM/DD — already the app's native format
  m = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/)
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`

  // "12 Jan 2026" / "12 January 2026"
  m = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(20\d{2})\b/)
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()]
    if (mon) return `${m[3]}-${mon}-${pad(m[1])}`
  }

  // "Jan 12, 2026"
  m = text.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(20\d{2})\b/)
  if (m) {
    const mon = MONTHS[m[1].slice(0, 3).toLowerCase()]
    if (mon) return `${m[3]}-${mon}-${pad(m[2])}`
  }

  // Day-first numeric with Buddhist year, e.g. "17/07/2569" or "17.07.2569"
  m = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](25\d{2})\b/)
  if (m) {
    const day = parseInt(m[1], 10)
    const mon = parseInt(m[2], 10)
    if (day >= 1 && day <= 31 && mon >= 1 && mon <= 12) {
      return `${beToCe(m[3])}-${pad(m[2])}-${pad(m[1])}`
    }
  }

  // Day-first numeric, e.g. "12/01/2026" or "12.01.2026" — most receipts outside the US print DD/MM/YYYY
  m = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/)
  if (m) {
    const day = parseInt(m[1], 10)
    const mon = parseInt(m[2], 10)
    if (day >= 1 && day <= 31 && mon >= 1 && mon <= 12) {
      return `${m[3]}-${pad(m[2])}-${pad(m[1])}`
    }
  }

  // "16 Sep 26" — 2-digit year on an English bank-transfer slip; Gregorian, not Buddhist Era
  // (Buddhist Era only applies to Thai-labeled slips, which print the 4-digit BE year instead)
  m = text.match(new RegExp(`\\b(\\d{1,2})\\s+(${ENGLISH_MONTH_PATTERN})[a-z]*\\s+(\\d{2})\\b`, 'i'))
  if (m) {
    const mon = MONTHS[m[2].toLowerCase()]
    if (mon) return `20${m[3]}-${mon}-${pad(m[1])}`
  }

  return null
}

// Receipts print the merchant name as the first line, in the largest font on the page.
const BOILERPLATE_LINE = /^(tel|phone|fax|www\.|https?:|receipt|invoice|order|table|no\.?\s*\d|address|\d+$)/i
const THAI_BOILERPLATE_LINE = /^(วันที่|เวลา|เลขที่อ้างอิง|หมายเลขอ้างอิง|รหัสอ้างอิง|จำนวนเงิน|จำนวน|โอนเงิน|ยอดโอน|ยอดเงิน|รวม|ยอดรวม|ยอดสุทธิ)/

function parseMerchantName(text: string): string | null {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  for (const line of lines) {
    if (line.length < 2) continue
    if (BOILERPLATE_LINE.test(line)) continue
    if (THAI_BOILERPLATE_LINE.test(line)) continue
    // Thai script has no Latin letters — a Thai-only merchant/bank name must not be rejected here
    if (!/[a-zA-Z฀-๿]/.test(line)) continue
    return line
  }
  return null
}

// A bank-transfer slip's memo field, e.g. "Note: dinner" or "บันทึกช่วยจำ" — value may sit on the
// label's own line or, like the amount, stack on the line below.
function parseNote(lines: string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(?:note|บันทึกช่วยจำ)\s*[:-]?\s*(.*)$/i)
    if (!m) continue
    if (m[1]) return m[1]
    if (lines[i + 1]) return lines[i + 1]
  }
  return null
}

// "Bank reference no. 597071" same-line, or label/value stacked on separate lines (real OCR
// output commonly does this); "Transaction reference" (no "no.") is a different field, skipped.
function parseReferenceNo(lines: string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/reference\s*no\.?\s*[:-]?\s*(.*)$/i)
    if (!m) continue
    const val = m[1].replace(/^[.:\s-]+/, '').trim()
    if (val) return val
    if (lines[i + 1]) return lines[i + 1]
  }
  return null
}

// "What was it": a slip's own memo, else its reference number, else the regular merchant-name heuristic.
function parseDesc(text: string): string | null {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  return parseNote(lines) ?? parseReferenceNo(lines) ?? parseMerchantName(text)
}

// "From <name> <account/bank...>" on a bank-transfer slip. OCR'd names rarely match a saved
// person exactly, so this checks whether a known person's name appears within the line at all.
function parsePayerName(text: string, people: string[]): string | null {
  const m = text.match(/^from\s+(.+)$/im)
  if (!m) return null
  const line = m[1].toLowerCase()
  return people.find(p => p && line.includes(p.toLowerCase())) ?? null
}

export interface ReceiptScanResult {
  amount: string | null
  date: string | null
  merchant: string | null
  payer: string | null
}

export interface ReceiptLineItem {
  desc: string
  amount: string
}

export interface ReceiptLineDraft {
  key: string
  desc: string
  amount: string
  category: Category
  include: boolean
}

export interface ReceiptLinesScanResult {
  date: string | null
  payer: string | null
  merchant: string | null
  lines: ReceiptLineDraft[]
}

// Skip totals, tax, change, and other non-item rows when mining line items.
const SKIP_LINE_ITEM =
  /\b(grand\s*total|sub\s*total|subtotal|total\s*due|amount\s*due|net\s*total|total\s*amount|balance\s*due|amount|total|tax|vat|gst|change|cash|card|credit|debit|fee|service\s*charge)\b|รวม|ยอดรวม|ยอดสุทธิ|ยอดชำระ|จำนวนเงิน|จำนวน|ยอดโอน|ยอดเงิน|ภาษี|เงินสด|เงินทอน|รับเงิน|ชำระ|ส่วนลด|ค่าบริการ/i

const AMOUNT_AT_END =
  /^(.+?)\s+(\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+\.\d{2}|\d{1,3}(?:,\d{3})+)\s*(?:THB|฿|บาท)?$/i
const AMOUNT_AT_START =
  /^(\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+\.\d{2})\s*(?:THB|฿|บาท)?\s+(.+)$/i
const AMOUNT_ONLY =
  /^(\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+\.\d{2}|\d{1,3}(?:,\d{3})+)\s*(?:THB|฿|บาท)?$/i

function formatAmount(raw: string): string | null {
  const n = parseFloat(raw.replace(/,/g, ''))
  if (!(n > 0) || String(Math.trunc(n)).length > MAX_AMOUNT_DIGITS) return null
  return n.toFixed(2)
}

/** Guess a trip category from item wording; defaults to Other. */
export function guessCategory(desc: string): Category {
  const d = desc.toLowerCase()
  if (/cafe|coffee|กาแฟ|ลาเต้|latte|cappuccino|espresso|starbucks|ชา(?:เขียว|เย็น)?/.test(d)) return 'Cafe'
  if (/dessert|cake|ไอศกรีม|ไอศครีม|ขนม|ของหวาน|donut|คุกกี้/.test(d)) return 'Dessert'
  if (/beer|wine|cocktail|เหล้า|เบียร์|โซจู|whisky|whiskey/.test(d)) return 'Drinks'
  if (/hotel|โรงแรม|ที่พัก|resort/.test(d)) return 'Hotel'
  if (/taxi|grab|bolt|uber|bts|mrt|รถ|น้ำมัน|parking|จอด/.test(d)) return 'Transport'
  if (/flight|airline|ตั๋วเครื่องบิน|สนามบิน/.test(d)) return 'Flight'
  if (/7-?11|grocery|supermarket|แม็คโคร|lotus|big\s*c|top\s*s|ซีพี/.test(d)) return 'Groceries'
  if (/pharmacy|ยา|คลินิก|โรงพยาบาล|hospital/.test(d)) return 'Health'
  if (/gift|ของขวัญ/.test(d)) return 'Gift'
  if (/movie|cinema|concert|ticket|สวนสนุก|activity/.test(d)) return 'Entertainment'
  if (/shop|mall|เสื้อผ้า|shirt|bag/.test(d)) return 'Shopping'
  if (/food|ข้าว|ผัด|ต้ม|แกง|ก๋วยเตี๋ยว|noodles|ramen|burger|pizza|meal|lunch|dinner|breakfast|ร้านอาหาร/.test(d)) return 'Food'
  return 'Other'
}

/**
 * Pull merchandise-style line items (description + amount) out of OCR text.
 * Skips totals/tax/change. Pure — unit-tested without OCR.
 */
export function parseLineItems(text: string): ReceiptLineItem[] {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  const items: ReceiptLineItem[] = []
  const seen = new Set<string>()

  let pendingDesc: string | null = null

  function pushItem(desc: string, amountRaw: string) {
    if (desc.length < 2 || /^\d+$/.test(desc)) return
    if (SKIP_LINE_ITEM.test(desc)) return
    const amount = formatAmount(amountRaw)
    if (!amount) return
    const key = `${desc.toLowerCase()}|${amount}`
    if (seen.has(key)) return
    seen.add(key)
    items.push({ desc, amount })
  }

  for (const line of lines) {
    let desc = ''
    let amountRaw = ''
    let m = line.match(AMOUNT_AT_END)
    if (m) {
      desc = m[1].replace(/^[-*•·.\s]+/, '').trim()
      amountRaw = m[2]
    } else {
      m = line.match(AMOUNT_AT_START)
      if (m) {
        amountRaw = m[1]
        desc = m[2].replace(/^[-*•·.\s]+/, '').trim()
      }
    }

    if (desc && amountRaw) {
      pendingDesc = null
      pushItem(desc, amountRaw)
      continue
    }

    // Real OCR often stacks the item name and its price on separate lines
    const onlyAmount = line.match(AMOUNT_ONLY)
    if (onlyAmount && pendingDesc) {
      pushItem(pendingDesc, onlyAmount[1])
      pendingDesc = null
      continue
    }

    const candidate = line.replace(/^[-*•·.\s]+/, '').trim()
    if (
      candidate.length >= 2 &&
      !/^\d+$/.test(candidate) &&
      !SKIP_LINE_ITEM.test(candidate) &&
      /[a-zA-Z฀-๿]/.test(candidate)
    ) {
      pendingDesc = candidate
    } else {
      pendingDesc = null
    }
  }

  return items
}

function toDrafts(items: ReceiptLineItem[]): ReceiptLineDraft[] {
  return items.map((it, i) => ({
    key: `line-${i}-${it.desc.slice(0, 12)}`,
    desc: it.desc,
    amount: it.amount,
    category: guessCategory(it.desc),
    include: true
  }))
}

// Cloud OCR via the /api/ocr edge proxy (opentyphoon.ai). Returns extracted text,
// or null on any failure so the caller falls back to in-browser Tesseract.
async function cloudOcr(file: File): Promise<string | null> {
  try {
    const form = new FormData()
    form.append('file', file)
    // must exceed api/ocr.ts's own 20s upstream timeout — aborting sooner falls back to
    // Tesseract while the edge function keeps burning a paid OCR call nobody reads
    const res = await fetch('/api/ocr', { method: 'POST', body: form, signal: AbortSignal.timeout(21_000) })
    if (!res.ok) return null
    const { text } = (await res.json()) as { text?: string }
    if (!text || !text.trim()) return null
    return text
  } catch {
    return null
  }
}

async function ocrText(file: File): Promise<string> {
  let text = await cloudOcr(file)
  if (text === null) {
    const tesseract = await loadTesseract()
    const { data: { text: local } } = await tesseract.recognize(file, 'eng+tha')
    text = local
  }
  return text
}

export async function scanReceipt(file: File, people: string[] = []): Promise<ReceiptScanResult> {
  const text = await ocrText(file)
  return {
    amount: parseAmount(text),
    date: parseDate(text),
    merchant: parseDesc(text),
    payer: parsePayerName(text, people)
  }
}

/**
 * OCR a receipt into editable line-item drafts for the review checklist.
 * Reuses the same cloud→Tesseract text path as scanReceipt; no second OCR vendor.
 */
export async function scanReceiptLines(file: File, people: string[] = []): Promise<ReceiptLinesScanResult> {
  const text = await ocrText(file)
  const date = parseDate(text)
  const payer = parsePayerName(text, people)
  const merchant = parseDesc(text)
  let lines = toDrafts(parseLineItems(text))
  // merchandise receipts with no parseable rows — fall back to one candidate from the total/merchant heuristics
  if (lines.length === 0) {
    const amount = parseAmount(text)
    if (amount || merchant) {
      lines = toDrafts([{ desc: merchant ?? '', amount: amount ?? '' }])
    }
  }
  return { date, payer, merchant, lines }
}
