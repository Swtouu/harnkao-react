import { supabaseAdmin } from './_lib/supabaseAdmin'

export const config = { runtime: 'edge' }

const UPSTREAM = 'https://api.opentyphoon.ai/v1/ocr'
const MAX_FILE_BYTES = 8 * 1024 * 1024
const OCR_MAX_PER_WINDOW = 20
const OCR_WINDOW_MS = 60 * 60 * 1000

// App policy, not user input — the client sends only the image.
const OCR_PARAMS: Record<string, string> = {
  model: 'typhoon-ocr',
  task_type: 'default',
  max_tokens: '16384',
  temperature: '0.1',
  top_p: '0.6',
  repetition_penalty: '1.2',
}

function sameHost(req: Request, value: string | null): boolean {
  if (!value) return false
  try {
    return new URL(value).host === new URL(req.url).host
  } catch {
    return false
  }
}

function requestAllowed(req: Request): boolean {
  return sameHost(req, req.headers.get('origin')) || sameHost(req, req.headers.get('referer'))
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.headers.get('x-real-ip') || 'unknown'
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  if (!requestAllowed(req)) return new Response('origin not allowed', { status: 403 })

  const supabase = supabaseAdmin()
  if (!supabase) return new Response('Service unavailable', { status: 503 })

  const { data: limit } = await supabase
    .rpc('bump_ocr_rate_limit', { p_ip: clientIp(req), p_max: OCR_MAX_PER_WINDOW, p_window_ms: OCR_WINDOW_MS })
    .single<{ allowed: boolean; request_count: number }>()
  if (!limit?.allowed) return new Response('Too many OCR requests', { status: 429 })

  const key = process.env.OPENTYPHOON_API_KEY
  if (!key) return new Response('Service unavailable', { status: 503 })

  let file: FormDataEntryValue | null
  try {
    const form = await req.formData()
    file = form.get('file')
  } catch {
    return new Response('Invalid form data', { status: 400 })
  }
  if (!(file instanceof File)) return new Response('file required', { status: 400 })
  if (!file.type.startsWith('image/')) return new Response('file must be an image', { status: 400 })
  if (file.size > MAX_FILE_BYTES) return new Response('file too large', { status: 413 })

  const body = new FormData()
  body.append('file', file)
  for (const [k, v] of Object.entries(OCR_PARAMS)) body.append(k, v)

  let r: Response
  try {
    r = await fetch(UPSTREAM, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body,
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    return new Response('OCR upstream unreachable', { status: 502 })
  }

  if (!r.ok) return new Response('OCR upstream failed', { status: 502 })

  let data: {
    results?: {
      success?: boolean
      message?: { choices?: { message?: { content?: string } }[] }
      error?: string
    }[]
  }
  try {
    data = await r.json()
  } catch {
    return new Response('OCR upstream returned invalid JSON', { status: 502 })
  }

  const pages = (data.results ?? [])
    .filter(p => p.success)
    .map(p => p.message?.choices?.[0]?.message?.content ?? '')
    .filter(Boolean)

  if (!pages.length) return new Response('OCR returned no text', { status: 502 })

  // Content may be JSON with a natural_text field, or plain text.
  const text = pages
    .map(c => {
      try {
        const parsed = JSON.parse(c) as { natural_text?: unknown }
        return typeof parsed.natural_text === 'string' ? parsed.natural_text : c
      } catch {
        return c
      }
    })
    .join('\n')

  return new Response(JSON.stringify({ text }), {
    headers: { 'content-type': 'application/json' },
  })
}
