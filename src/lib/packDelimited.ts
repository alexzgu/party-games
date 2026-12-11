type Delimiter = ',' | '\t'

/** Parse complete records, retaining embedded line endings verbatim. */
export function parseDelimited(text: string, delimiter: Delimiter): { rows: string[][]; error?: string } {
  const source = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let closed = false
  let line = 1
  let openingLine = 1

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        field += ch
        if (ch === '\n' || (ch === '\r' && source[i + 1] !== '\n')) line++
      }
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
      closed = false
    } else if (ch === '\r' || ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      closed = false
      if (ch === '\r' && source[i + 1] === '\n') i++
      line++
    } else if (closed || (ch === '"' && field.length > 0)) {
      return { rows, error: `Unexpected character on line ${line}` }
    } else if (ch === '"') {
      quoted = true
      openingLine = line
    } else {
      field += ch
    }
  }
  if (quoted) return { rows, error: `Unclosed quote on line ${openingLine}` }
  if (row.length || field.length || closed) rows.push([...row, field])
  return { rows }
}

const spreadsheetPrefix = /^[=+@'\t\r-]/

function csvCell(value: string): string {
  const safe = spreadsheetPrefix.test(value) ? "'" + value : value
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe
}

export function serializeCsv(headers: string[], rows: string[][]): string {
  return '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** Call only after recognizing the Party Box CSV version. */
export function unescapeSpreadsheetCell(value: string): string {
  const rest = value.slice(1)
  return value.startsWith("'") && spreadsheetPrefix.test(rest) ? rest : value
}

export function sniffDelimiter(text: string): Delimiter | null {
  for (const delimiter of ['\t', ','] as const) {
    const { rows, error } = parseDelimited(text, delimiter)
    const records = rows.filter(row => row.length > 1 || row[0].trim() !== '')
    if (error || records.length < 2) continue
    const width = records[0].length
    if (width > 1 && records.every(row => row.length === width)) return delimiter
  }
  return null
}
