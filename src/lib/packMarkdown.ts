/** Quote values that would be ambiguous in a field or at the start of a line. */
export function encodeMdValue(value: string, delimiters: string[] = ['|', ',']): string {
  const markup = /^(?:[-+*•#>"'`~_!\[\\]|\d+[.)](?:\s|$))/
  if (value !== value.trim() || /[\r\n]/.test(value) || markup.test(value)
      || delimiters.some(delimiter => delimiter.length > 0 && value.includes(delimiter))) {
    return JSON.stringify(value)
  }
  return value
}

export function decodeMdValue(raw: string): string {
  const value = raw.trim()
  if (value.startsWith('"')) {
    try {
      const decoded: unknown = JSON.parse(value)
      if (typeof decoded === 'string') return decoded
    } catch {
      // Handwritten text can begin with a literal quote.
    }
  }
  return value
}

export function splitUnquoted(line: string, sep: string): string[] {
  if (!sep) return [line]
  const parts: string[] = []
  let part = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted && ch === '\\' && i + 1 < line.length) {
      part += ch + line[++i]
    } else if (!quoted && ch === '\\' && line[i + 1] === '|') {
      part += '|'
      i++
    } else if (!quoted && line.startsWith(sep, i)) {
      parts.push(part)
      part = ''
      i += sep.length - 1
    } else {
      if (ch === '"' && (quoted || !part.trim())) quoted = !quoted
      part += ch
    }
  }
  parts.push(part)
  return parts
}

function tableCells(line: string): string[] {
  const text = line.trim()
  const cells = splitUnquoted(text, '|')
  if (text.startsWith('|')) cells.shift()
  if (text.endsWith('|') && cells[cells.length - 1] === '') cells.pop()
  return cells.map(decodeMdValue)
}

export function parseMarkdownTable(lines: string[]): { headers: string[]; rows: string[][] } | null {
  const content = lines.filter(line => line.trim() !== '')
  if (content.length < 2 || !content[0].includes('|')) return null
  const headers = tableCells(content[0])
  const separators = tableCells(content[1])
  if (!headers.length || headers.length !== separators.length
      || !separators.every(cell => /^:?-{3,}:?$/.test(cell))) return null
  const rows = content.slice(2).map(tableCells)
  return rows.every(row => row.length === headers.length) ? { headers, rows } : null
}

type Section = { meta: Record<string, string>; body: string; startLine: number }

/** startLine is the one-based line of the heading, or 1 for an unheaded document. */
export function splitPackSections(text: string): Section[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|[\n\r]/)
  const sections: Section[] = []
  let start = 0
  let name: string | undefined

  function finish(end: number): void {
    const meta: Record<string, string> = {}
    let body = start
    if (name !== undefined) {
      meta.name = name
      body++
    }
    let cursor = body
    while (cursor < end) {
      if (!lines[cursor].trim()) {
        cursor++
        continue
      }
      const field = /^(Game|ID|Blurb|Private|Emoji):[ \t]*(.*)$/i.exec(lines[cursor])
      if (!field) break
      meta[field[1].toLowerCase()] = decodeMdValue(field[2])
      body = ++cursor
    }
    sections.push({ meta, body: lines.slice(body, end).join('\n'), startLine: start + 1 })
  }

  for (let i = 0; i < lines.length; i++) {
    const heading = /^#\s+Pack:[ \t]*(.*)$/i.exec(lines[i])
    if (!heading) continue
    if (name !== undefined) finish(i)
    start = i
    name = decodeMdValue(heading[1])
  }
  finish(lines.length)
  return sections
}

export function stripListPrefix(line: string): string {
  return line.trim().replace(/^(?:[-*•]|\d+[.)])(?:\s+|$)/, '')
}
