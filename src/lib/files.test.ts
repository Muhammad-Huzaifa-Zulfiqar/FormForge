import { describe, expect, it } from 'vitest'
import { MAX_TOTAL_BYTES, readUploads, safeFilename } from './files'

const file = (name: string, bytes: number[] | Uint8Array<ArrayBuffer>) =>
  ['f', new File([new Uint8Array(bytes)], name)] as [string, File]

describe('safeFilename', () => {
  it('drops folders, control characters and leading dots', () => {
    expect(safeFilename('../../etc/passwd')).toBe('passwd')
    expect(safeFilename('C:\\docs\\a.pdf')).toBe('a.pdf')
    expect(safeFilename('a"\r\nb.pdf')).toBe('ab.pdf')
    expect(safeFilename('..')).toBe('file')
  })
  it('shortens long names but keeps the extension', () => {
    const name = safeFilename('x'.repeat(300) + '.pdf')
    expect([name.length, name.endsWith('.pdf')]).toEqual([120, true])
  })
})

describe('readUploads', () => {
  it('accepts each type by its real contents', async () => {
    const webp = [...'RIFF0000WEBP'].map((c) => c.charCodeAt(0))
    const res = await readUploads([file('A.PNG', [0x89, 0x50, 0x4e, 0x47]), file('b.webp', webp), file('c.csv', [65, 44, 66])])
    expect('uploads' in res && res.uploads.map((u) => u.mime)).toEqual(['image/png', 'image/webp', 'text/csv'])
  })
  it('refuses scripts, disguised files, empty files and names without a type', async () => {
    for (const f of [file('x.svg', [60]), file('x.pdf.exe', [77, 90]), file('x.txt', [65, 0]), file('x.pdf', []), file('pdf', [65]), file('constructor', [65])]) {
      expect(await readUploads([f])).toMatchObject({ status: 400 })
    }
  })
  it('limits the total size', async () => {
    const half = new Uint8Array(MAX_TOTAL_BYTES / 2).fill(65)
    expect(await readUploads([file('a.txt', half), file('b.txt', half)])).toHaveProperty('uploads')
    expect(await readUploads([file('a.txt', half), file('b.txt', half), file('c.txt', [65])])).toMatchObject({ status: 413 })
  })
})
