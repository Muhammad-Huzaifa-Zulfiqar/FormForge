export const UPLOAD_BUCKET = 'form-uploads'
export const MAX_FILES = 5
// Vercel refuses requests over 4.5 MB, so this leaves room for the text fields.
export const MAX_TOTAL_BYTES = 4 * 1024 * 1024

type Check = (b: Uint8Array) => boolean
const startsWith = (...bytes: number[]): Check => (b) => bytes.every((x, i) => b[i] === x)
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
const zip = startsWith(0x50, 0x4b, 0x03, 0x04)
const text: Check = (b) => !b.includes(0)

// Allowed types, each with a look at the first bytes, because names and browser
// types can lie. HTML and SVG are left out on purpose: they can carry scripts.
const TYPES = new Map<string, [mime: string, check: Check]>([
  ['pdf', ['application/pdf', startsWith(0x25, 0x50, 0x44, 0x46)]],
  ['png', ['image/png', startsWith(0x89, 0x50, 0x4e, 0x47)]],
  ['jpg', ['image/jpeg', startsWith(0xff, 0xd8, 0xff)]],
  ['jpeg', ['image/jpeg', startsWith(0xff, 0xd8, 0xff)]],
  ['gif', ['image/gif', startsWith(0x47, 0x49, 0x46, 0x38)]],
  ['webp', ['image/webp', (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP']],
  ['docx', ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip]],
  ['xlsx', ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip]],
  ['zip', ['application/zip', zip]],
  ['txt', ['text/plain', text]],
  ['csv', ['text/csv', text]],
])

export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const clean = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '').replace(/^\.+/, '').trim()
  if (clean.length <= 120) return clean || 'file'
  const dot = clean.lastIndexOf('.')
  const ext = dot > 0 ? clean.slice(dot).slice(0, 10) : ''
  return clean.slice(0, 120 - ext.length) + ext
}

export type Upload = { field: string; filename: string; mime: string; bytes: Uint8Array }
type Result = { uploads: Upload[] } | { error: string; status: 400 | 413 }

export async function readUploads(entries: [string, File][]): Promise<Result> {
  // A file input left empty still sends a nameless, empty file.
  const chosen = entries.filter(([, f]) => f.name || f.size)
  if (chosen.length > MAX_FILES) return { error: `Too many files. The limit is ${MAX_FILES}.`, status: 413 }
  if (chosen.reduce((sum, [, f]) => sum + f.size, 0) > MAX_TOTAL_BYTES) {
    return { error: 'The files are too large. The limit is 4 MB in total.', status: 413 }
  }

  const uploads: Upload[] = []
  for (const [field, file] of chosen) {
    const filename = safeFilename(file.name)
    const type = filename.includes('.') ? TYPES.get(filename.split('.').pop()!.toLowerCase()) : undefined
    if (!type) return { error: `${filename}: this file type is not accepted`, status: 400 }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!bytes.length) return { error: `${filename}: the file is empty`, status: 400 }
    if (!type[1](bytes)) return { error: `${filename}: the contents do not match the file type`, status: 400 }
    // The stored type is ours, never the one the sender claimed.
    uploads.push({ field: field.slice(0, 64), filename, mime: type[0], bytes })
  }
  return { uploads }
}
