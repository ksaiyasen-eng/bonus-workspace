// Reads the first sheet of an .xlsx file into rows of text, with no library: an .xlsx is a zip of XML files.
// Works in the browser and in Node 18+ (DecompressionStream), so the tests can run it too.

const td = new TextDecoder()

async function inflateRaw(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** The files inside a zip, by name. Only stored (0) and deflated (8) entries, which is all an .xlsx uses. */
async function unzip(buf: ArrayBuffer): Promise<Map<string, string>> {
  const b = new Uint8Array(buf), v = new DataView(buf)
  let end = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break }
  if (end < 0) throw new Error('not-zip')
  const files = new Map<string, string>()
  let p = v.getUint32(end + 16, true)
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('not-zip')
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true)
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const name = td.decode(b.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet1\.xml)$/.test(name)) continue
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const raw = b.subarray(start, start + size)
    if (method !== 0 && method !== 8) throw new Error('not-zip')
    files.set(name, td.decode(method === 8 ? await inflateRaw(raw) : raw))
  }
  return files
}

const unescape = (t: string) =>
  t.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[e.toLowerCase()])
// text runs of one cell or shared string; <t/> is empty and <rPh> holds a reading aid, not the text
const texts = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unescape(m[1] ?? '')).join('')
const colOf = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1

/** Rows of the first sheet. Throws Error('not-xlsx') when the file is not an Excel workbook. */
export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  let files: Map<string, string>
  try { files = await unzip(buf) } catch { throw new Error('not-xlsx') }
  const sheet = files.get('xl/worksheets/sheet1.xml')
  if (!sheet) throw new Error('not-xlsx')
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => texts(m[1] ?? ''))
  return [...sheet.matchAll(/<row(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((row) => {
    const out: string[] = []
    for (const c of (row[1] ?? '').matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], body = c[2] ?? ''
      const ref = /\br="([A-Z]+\d*)"/.exec(attrs)?.[1]
      const type = /\bt="(\w+)"/.exec(attrs)?.[1]
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
      const val = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(body) : unescape(v ?? '')
      out[ref ? colOf(ref) : out.length] = val
    }
    return Array.from(out, (x) => x ?? '')
  })
}
