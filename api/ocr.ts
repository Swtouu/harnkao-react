export const config = { runtime: 'edge' }

const UPSTREAM = 'https://api.opentyphoon.ai/v1/ocr'
const MAX_FILE_BYTES = 8 * 1024 * 1024

// App policy, not user input — the client sends only the image.
const OCR_PARAMS: Record<string, string> = {
  model: 'typhoon-ocr',
  task_type: 'default',
  max_tokens: '16384',
  temperature: '0.1',
  top_p: '0.6',
  repetition_penalty: '1.2',
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })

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
