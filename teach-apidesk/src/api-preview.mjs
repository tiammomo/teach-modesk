import { formatJSON } from './api-model.mjs'

// Keep offsets into one string. Splitting a body made up of newlines or
// tokenizing all JSON rows up front would allocate far more than the body.
export const pageLines = 120
export const pageSize = 16384
const maxMatches = 1000

export function indexBody(raw, pretty) {
  let text = raw
  let json = false
  if (pretty && raw.length <= 120000) {
    try {
      text = formatJSON(raw)
      json = true
    } catch {
      // Invalid JSON and excessive indentation fall back to the raw response.
    }
  }
  const pages = []
  let start = 0
  let line = 1
  let rows = 0
  let lastBreak = -1
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      lastBreak = i
      if (++rows < pageLines && i - start < pageSize) continue
    } else if (i - start < pageSize) continue

    if (lastBreak >= start) {
      pages.push({ start, end: lastBreak, line })
      start = lastBreak + 1
      line += rows
      rows = 0
    } else {
      // A single huge line (e.g. minified JSON or Base64). Preserve the
      // original line number and avoid breaking CRLF and surrogate pairs.
      const low = text.charCodeAt(i)
      const end = low >= 0xdc00 && low <= 0xdfff ? i - 1 : i
      pages.push({ start, end, line })
      start = end
    }
  }
  pages.push({ start, end: text.length, line })
  return { text, json, pages }
}

export function findBody({ text, pages }, query, exact) {
  const hits = []
  if (query && !query.includes('\n')) {
    const re = new RegExp(query.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'), exact ? 'gu' : 'giu')
    let page = 0
    for (const match of text.matchAll(re)) {
      if (hits.length >= maxMatches) return { hits, limited: true }
      // Move a split-line match wholly onto the page containing its end.
      // Input is a single line capped at 200 characters by the find bar.
      const end = match.index + match[0].length
      while (page + 1 < pages.length && pages[page + 1].start < end) page++
      hits.push({ start: match.index, end, page })
    }
  }
  return { hits, limited: false }
}

function tokenize(line) {
  const parts = []
  const re = /"(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  let pos = 0
  for (const hit of line.matchAll(re)) {
    const text = hit[0]
    const end = hit.index + text.length
    const kind = text.startsWith('"') ? (line[end] === ':' ? 'key' : 'str') : 'literal'
    if (hit.index > pos) parts.push({ text: line.slice(pos, hit.index) })
    parts.push({ text, kind })
    pos = end
  }
  if (pos < line.length) parts.push({ text: line.slice(pos) })
  return parts
}

// Split only visible syntax tokens at hit boundaries. A match may span a
// JSON key, punctuation, and value, or continue into the next page.
export function renderPage({ text, json, pages }, page, hits) {
  const { line, end } = pages[page]
  let start = pages[page].start
  let hit = 0
  while (hits[hit]?.page < page) hit++
  if (hits[hit]?.start < start) start = hits[hit].start
  let nextHit = hit
  while (hits[nextHit]?.page === page) nextHit++
  const stop = hits[nextHit]?.start < end ? hits[nextHit].start : end
  const continued = start > 0 && text[start - 1] !== '\n'
  const partialEnd = stop < text.length && text[stop] !== '\n'
  let offset = start
  const lines = text.slice(start, stop).split('\n').map((row, i, rows) => {
    const fragment = (i === 0 && continued) || (i === rows.length - 1 && partialEnd)
    const parts = json && !fragment ? tokenize(row) : [{ text: row }]
    const spans = []
    for (const part of parts) {
      const until = offset + part.text.length
      while (offset < until) {
        const match = hits[hit]
        const inside = match && offset >= match.start
        const next = match ? Math.min(until, inside ? match.end : match.start) : until
        spans.push({ text: text.slice(offset, next), kind: part.kind, hit: inside ? hit : undefined })
        offset = next
        if (match && offset === match.end) hit++
      }
    }
    offset++
    return spans
  })
  return { line, lines, continued, partialEnd }
}
