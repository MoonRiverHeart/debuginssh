import type { ReactNode } from 'react'

/**
 * A small, dependency-free Markdown renderer for AI answers (issues #30–#32).
 *
 * It intentionally supports only the block types the DSH prompts ask for:
 * headings, paragraphs, lists, tables, fenced code, blockquotes, rules and the
 * usual inline emphasis. Everything is rendered as React elements, so model
 * output can never inject HTML.
 */

export type MarkdownBlock =
  | { kind: 'heading'; depth: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'list'; ordered: boolean; items: { depth: number; text: string }[] }
  | { kind: 'table'; header: string[]; align: ('left' | 'center' | 'right')[]; rows: string[][] }
  | { kind: 'quote'; text: string }
  | { kind: 'rule' }

const FENCE = /^```\s*([\w+#.-]*)\s*$/
const HEADING = /^(#{1,6})\s+(.*\S)\s*$/
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/
const LIST_ITEM = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/
const QUOTE = /^\s*>\s?(.*)$/

function splitRow(line: string): string[] {
  let value = line.trim()
  if (value.startsWith('|')) value = value.slice(1)
  if (value.endsWith('|')) value = value.slice(0, -1)
  const cells: string[] = []
  let cell = ''
  let escaped = false
  for (const char of value) {
    if (escaped) {
      cell += char
      escaped = false
    } else if (char === '\\') {
      escaped = true
    } else if (char === '|') {
      cells.push(cell.trim())
      cell = ''
    } else {
      cell += char
    }
  }
  cells.push(cell.trim())
  return cells
}

function alignment(separator: string): ('left' | 'center' | 'right')[] {
  return splitRow(separator).map((cell) => {
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    if (left && right) return 'center'
    if (right) return 'right'
    return 'left'
  })
}

function startsBlock(line: string): boolean {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    RULE.test(line) ||
    LIST_ITEM.test(line) ||
    QUOTE.test(line)
  )
}

/** Exported so the block grammar can be tested without a DOM. */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index += 1
      continue
    }

    const fence = line.match(FENCE)
    if (fence) {
      const language = fence[1] || ''
      const body: string[] = []
      index += 1
      while (index < lines.length && !/^```\s*$/.test(lines[index])) {
        body.push(lines[index])
        index += 1
      }
      index += 1
      blocks.push({ kind: 'code', language, text: body.join('\n') })
      continue
    }

    const heading = line.match(HEADING)
    if (heading) {
      blocks.push({ kind: 'heading', depth: heading[1].length, text: heading[2] })
      index += 1
      continue
    }

    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' })
      index += 1
      continue
    }

    if (
      line.includes('|') &&
      index + 1 < lines.length &&
      TABLE_SEPARATOR.test(lines[index + 1])
    ) {
      const header = splitRow(line)
      const align = alignment(lines[index + 1])
      const rows: string[][] = []
      index += 2
      while (
        index < lines.length &&
        lines[index].trim() &&
        lines[index].includes('|') &&
        !startsBlock(lines[index])
      ) {
        rows.push(splitRow(lines[index]))
        index += 1
      }
      blocks.push({ kind: 'table', header, align, rows })
      continue
    }

    const listStart = line.match(LIST_ITEM)
    if (listStart) {
      const ordered = Boolean(listStart[3])
      const items: { depth: number; text: string }[] = []
      while (index < lines.length) {
        const match = lines[index].match(LIST_ITEM)
        if (!match || Boolean(match[3]) !== ordered) break
        items.push({
          depth: Math.min(4, Math.floor(match[1].replace(/\t/g, '  ').length / 2)),
          text: match[4],
        })
        index += 1
      }
      blocks.push({ kind: 'list', ordered, items })
      continue
    }

    if (QUOTE.test(line)) {
      const body: string[] = []
      while (index < lines.length) {
        const match = lines[index].match(QUOTE)
        if (!match) break
        body.push(match[1])
        index += 1
      }
      blocks.push({ kind: 'quote', text: body.join('\n') })
      continue
    }

    const body: string[] = [line]
    index += 1
    while (
      index < lines.length &&
      lines[index].trim() &&
      !startsBlock(lines[index]) &&
      !(lines[index].includes('|') && index + 1 < lines.length && TABLE_SEPARATOR.test(lines[index + 1]))
    ) {
      body.push(lines[index])
      index += 1
    }
    blocks.push({ kind: 'paragraph', text: body.join('\n') })
  }

  return blocks
}

const INLINE_SOURCE = [
  String.raw`\`([^\`]+)\``,
    String.raw`\*\*([^*]+)\*\*`,
    String.raw`__([^_]+)__`,
    String.raw`~~([^~]+)~~`,
    String.raw`\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)`,
  String.raw`\*([^*\n]+)\*`,
  String.raw`_([^_\n]+)_`,
].join('|')

/** Inline emphasis, code, links and the ❌/⚠️/✅ status markers. */
export function renderInline(text: string, keyPrefix = 'i'): ReactNode[] {
  const nodes: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  /* A fresh matcher per call: the recursive emphasis renderer used to reset a
     shared global regex and made the outer loop re-match forever. */
  const pattern = new RegExp(INLINE_SOURCE, 'g')
  let seq = 0

  const pushText = (value: string) => {
    if (!value) return
    const status = /^(.*?)([❌⚠️✅])(.*)$/.exec(value)
    if (!status) {
      nodes.push(value)
      return
    }
    if (status[1]) nodes.push(status[1])
    const tone =
      status[2] === '❌' ? 'md-tone-error' : status[2] === '⚠️' ? 'md-tone-warn' : 'md-tone-ok'
    nodes.push(
      <span key={`${keyPrefix}-tone-${seq++}`} className={tone}>
        {status[2]}
      </span>,
    )
    if (status[3]) nodes.push(status[3])
  }

  while ((match = pattern.exec(text))) {
    pushText(text.slice(last, match.index))
    const token = match[0]
    const key = `${keyPrefix}-${seq++}`
    if (match[1] !== undefined) {
      nodes.push(
        <code key={key} className="md-inline-code">
          {match[1]}
        </code>,
      )
    } else if (match[2] !== undefined || match[3] !== undefined) {
      nodes.push(
        <strong key={key} className="md-strong">
          {renderInline(match[2] ?? match[3], key)}
        </strong>,
      )
    } else if (match[4] !== undefined) {
      nodes.push(
        <del key={key} className="md-del">
          {match[4]}
        </del>,
      )
    } else if (match[5] !== undefined && match[6] !== undefined) {
      nodes.push(
        <a key={key} className="md-link" href={match[6]} target="_blank" rel="noreferrer noopener">
          {match[5]}
        </a>,
      )
    } else if (match[7] !== undefined || match[8] !== undefined) {
      nodes.push(
        <em key={key} className="md-em">
          {renderInline(match[7] ?? match[8], key)}
        </em>,
      )
    } else {
      nodes.push(token)
    }
    last = match.index + token.length
  }
  pushText(text.slice(last))
  return nodes
}

function renderList(
  block: Extract<MarkdownBlock, { kind: 'list' }>,
  key: string,
  depth = 0,
): ReactNode {
  const List = block.ordered ? 'ol' : 'ul'
  const items: ReactNode[] = []
  let index = 0
  while (index < block.items.length) {
    const item = block.items[index]
    if (item.depth > depth) {
      index += 1
      continue
    }
    if (item.depth < depth) break
    const nested: typeof block.items = []
    let next = index + 1
    while (next < block.items.length && block.items[next].depth > depth) {
      nested.push(block.items[next])
      next += 1
    }
    items.push(
      <li key={`${key}-li-${index}`}>
        {renderInline(item.text, `${key}-${index}`)}
        {nested.length
          ? renderList(
              { ...block, items: nested.map((entry) => ({ ...entry, depth: entry.depth - depth - 1 })) },
              `${key}-n-${index}`,
              0,
            )
          : null}
      </li>,
    )
    index = next
  }
  return (
    <List key={key} className="md-list">
      {items}
    </List>
  )
}

export function MarkdownView({ text, className = '' }: { text: string; className?: string }) {
  const blocks = parseMarkdown(text)
  return (
    <div className={`md-body ${className}`.trim()}>
      {blocks.map((block, index) => {
        const key = `b-${index}`
        if (block.kind === 'heading') {
          const Tag = `h${Math.min(6, Math.max(1, block.depth))}` as
            | 'h1'
            | 'h2'
            | 'h3'
            | 'h4'
            | 'h5'
            | 'h6'
          return (
            <Tag key={key} className={`md-heading md-h${block.depth}`}>
              {renderInline(block.text, key)}
            </Tag>
          )
        }
        if (block.kind === 'code') {
          return (
            <div key={key} className="md-code-block">
              {block.language ? <span className="md-code-lang">{block.language}</span> : null}
              <pre className="md-code">
                <code>{block.text}</code>
              </pre>
            </div>
          )
        }
        if (block.kind === 'table') {
          return (
            <div key={key} className="md-table-wrap">
              <table className="md-table">
                <thead>
                  <tr>
                    {block.header.map((cell, cellIndex) => (
                      <th
                        key={`${key}-h-${cellIndex}`}
                        style={{ textAlign: block.align[cellIndex] ?? 'left' }}
                      >
                        {renderInline(cell, `${key}-h-${cellIndex}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={`${key}-r-${rowIndex}`}>
                      {block.header.map((_, cellIndex) => (
                        <td
                          key={`${key}-c-${rowIndex}-${cellIndex}`}
                          style={{ textAlign: block.align[cellIndex] ?? 'left' }}
                        >
                          {renderInline(row[cellIndex] ?? '', `${key}-c-${rowIndex}-${cellIndex}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        if (block.kind === 'list') return renderList(block, key)
        if (block.kind === 'quote') {
          return (
            <blockquote key={key} className="md-quote">
              {renderInline(block.text, key)}
            </blockquote>
          )
        }
        if (block.kind === 'rule') return <hr key={key} className="md-rule" />
        return (
          <p key={key} className="md-paragraph">
            {renderInline(block.text, key)}
          </p>
        )
      })}
    </div>
  )
}
