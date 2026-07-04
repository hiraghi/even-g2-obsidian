import {
  CreateStartUpPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { createPretextMeasure, type MeasureFn, type PaginateBox } from './paginate'
import type { AppState, EditState, ListState, MirrorState } from './state'

const TEXT_CONTAINER_ID = 1
const TEXT_CONTAINER_NAME = 'main'
const MAX_CONTENT_LENGTH = 2000
const LIST_BODY_ROWS = 7
const LABEL_LIMIT = 64
const LIST_ITEM_NAME_LIMIT_BYTES = 63
const TRUNCATION_MARKER = '...'
// 7 body lines: header + 7 + footer = 9 total lines (same as list mode) so the
// mirror text fits the glasses container without firmware-side scrolling.
// widthPx: the 576px container loses 16px to padding on the device — lines
// measured at 561-565px wrap on the simulator while 559px fits, so the
// effective text width is 560px, not 576-2*paddingLength=568.
export const EDIT_BODY_BOX: PaginateBox = { widthPx: 560, heightPx: 189, lineHeightPx: 27 }
export const SINGLE_LINE_SAFETY_PX = 12
export const SINGLE_LINE_WIDTH_PX = EDIT_BODY_BOX.widthPx - SINGLE_LINE_SAFETY_PX
const TEXT_ENCODER = new TextEncoder()

export interface GlassesRenderer {
  render(screen: GlassesScreen): Promise<void>
}

export type GlassesScreen = { kind: 'text'; text: string }

export async function initGlasses(bridge: EvenAppBridge): Promise<GlassesRenderer> {
  const main = buildTextContainer('Loading...')

  const created = await bridge.createStartUpPageContainer(
    new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [main] }),
  )
  if (created !== 0) {
    // Non-zero typically means the container already exists (e.g. after a page
    // reload while the simulator/glasses kept the previous session's container).
    // The renderer below updates via textContainerUpgrade, which still works
    // against the existing container, so keep going instead of dying.
    console.warn(`createStartUpPageContainer returned ${created}; reusing existing container`)
  }

  return new DebouncedGlassesRenderer(bridge)
}

export function buildTextContainer(content: string): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: 0,
    yPosition: 0,
    width: 576,
    height: 288,
    borderWidth: 0,
    paddingLength: 4,
    containerID: TEXT_CONTAINER_ID,
    containerName: TEXT_CONTAINER_NAME,
    content,
    isEventCapture: 1,
  })
}

function allListItemLabels(state: ListState): string[] {
  return state.items.map(item => {
    const suffix = item.kind === 'dir' ? '/' : ''
    return truncateListItemLabel(item.label, suffix)
  })
}

export function formatScreen(state: AppState): string {
  const current = state.current
  if (current.mode === 'edit') return formatEdit(current)
  if (current.mode === 'mirror') return formatMirror(current)

  return formatList(current)
}

export interface EditPage {
  text: string
  start: number
  end: number
}

export function formatEdit(state: EditState, measure: MeasureFn = createPretextMeasure()): string {
  const rendered = renderEditDraft(state.draft, state.cursor.offset, state.composing)
  const units = editLineUnits(rendered, measure)
  const { cursorLine, totalLines } = editMirrorInfo(state, measure)
  const top = effectiveTopLine(state.scrollLine, cursorLine, totalLines)
  const bottom = Math.min(totalLines - 1, top + LIST_BODY_ROWS - 1)
  const status = editStatus(state)
  const dirty = state.dirty ? '*' : ''
  const kanaMark = state.ime.mode === 'kana' ? 'あ' : 'A'
  const footer = state.ime.candidates
    ? formatImeCandidates(state.ime.candidates, state.ime.selected)
    : state.composing
      ? `IME: ${state.composing}${state.ime.lookupFailed ? ' !err' : ''}`
      : `Click:close Double:save L${top + 1}-${bottom + 1}/${totalLines}`

  return fitScreen([
    `EDIT[${kanaMark}] ${compactPath(state.path)} Ln ${state.cursor.line},Col ${state.cursor.col} ${dirty} ${status}`.trim(),
    lineWindowText(units, top),
    footer,
  ], measure)
}

export function formatMirror(state: MirrorState, measure: MeasureFn = createPretextMeasure()): string {
  const rendered = renderEditDraft(state.text, state.cursorOffset, state.composing)
  const units = editLineUnits(rendered, measure)
  const { cursorLine, totalLines } = mirrorInfo(state, measure)
  const top = effectiveTopLine(state.scrollLine, cursorLine, totalLines)
  const bottom = Math.min(totalLines - 1, top + LIST_BODY_ROWS - 1)

  return fitScreen([
    `MIRROR ${compactPath(state.path)} L${top + 1}-${bottom + 1}/${totalLines}`,
    lineWindowText(units, top),
    state.composing ? `IME: ${state.composing}` : 'obsidian mirror  double:back',
  ], measure)
}

export function editMirrorInfo(
  state: EditState,
  measure: MeasureFn = createPretextMeasure(),
): { cursorLine: number; totalLines: number } {
  const rendered = renderEditDraft(state.draft, state.cursor.offset, state.composing)
  const units = editLineUnits(rendered, measure)
  return { cursorLine: lineOfOffset(units, Math.min(state.cursor.offset, rendered.length)), totalLines: units.length }
}

export function mirrorInfo(
  state: MirrorState,
  measure: MeasureFn = createPretextMeasure(),
): { cursorLine: number; totalLines: number } {
  const rendered = renderEditDraft(state.text, state.cursorOffset, state.composing)
  const units = editLineUnits(rendered, measure)
  return { cursorLine: lineOfOffset(units, Math.min(state.cursorOffset, rendered.length)), totalLines: units.length }
}

export function pageOfOffset(pages: EditPage[], offset: number): number {
  if (pages.length === 0) return 0
  const bounded = clamp(offset, 0, pages.at(-1)?.end ?? 0)
  const exact = pages.findIndex(page => bounded >= page.start && bounded < page.end)
  if (exact >= 0) return exact
  return pages.length - 1
}

function formatList(state: ListState, measure: MeasureFn = createPretextMeasure()): string {
  const selectedPage = Math.floor(state.selectedIndex / LIST_BODY_ROWS)
  const start = selectedPage * LIST_BODY_ROWS
  const visible = allListItemLabels(state).slice(start, start + LIST_BODY_ROWS)
  const totalPages = Math.max(1, Math.ceil(Math.max(1, state.items.length) / LIST_BODY_ROWS))
  const lines = visible.map((label, offset) => {
    const index = start + offset
    const marker = index === state.selectedIndex ? '>' : ' '
    return fitListRow(`${marker} ${label}`, measure)
  })

  while (lines.length < LIST_BODY_ROWS) lines.push('')

  return [
    fitSingleLine(`${state.title} ${compactPath(state.path)} (${selectedPage + 1}/${totalPages})`.trim(), measure),
    ...lines,
    fitSingleLine('tap:open  swipe:move  double:back', measure),
  ].join('\n')
}

// Metadata and list rows must stay on a single display line: wrapping grows the
// body past 7 lines and pushes content down or off the 288px container.
export function fitSingleLine(line: string, measure: MeasureFn = createPretextMeasure()): string {
  if (measuredLines(line, SINGLE_LINE_WIDTH_PX, measure) <= 1) return line

  let low = 0
  let high = line.length
  let best = 0

  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    if (measuredLines(`${line.slice(0, mid)}${TRUNCATION_MARKER}`, SINGLE_LINE_WIDTH_PX, measure) <= 1) {
      best = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }

  return `${line.slice(0, best)}${TRUNCATION_MARKER}`
}

export function fitListRow(row: string, measure: MeasureFn = createPretextMeasure()): string {
  return fitSingleLine(row, measure)
}

class DebouncedGlassesRenderer implements GlassesRenderer {
  private currentScreen: GlassesScreen = { kind: 'text', text: '' }
  private lastRender = ''
  private renderTimer: number | null = null
  private lastFlushAt = 0
  private writeChain: Promise<void> = Promise.resolve()
  private resolvers: Array<() => void> = []

  constructor(private readonly bridge: EvenAppBridge) {}

  render(screen: GlassesScreen): Promise<void> {
    this.currentScreen = { kind: 'text', text: screen.text.slice(0, MAX_CONTENT_LENGTH) }

    if (this.isCurrentRenderFlushed() && this.renderTimer === null) {
      return this.writeChain
    }

    const done = new Promise<void>(resolve => {
      this.resolvers.push(resolve)
    })

    if (this.renderTimer === null) {
      this.renderTimer = globalThis.setTimeout(() => {
        this.renderTimer = null
        this.lastFlushAt = Date.now()
        const screen = this.currentScreen
        if (this.isScreenFlushed(screen)) {
          this.resolvePending()
          return
        }

        this.writeChain = this.writeChain
          .then(() => this.flushScreen(screen))
          .then(() => undefined)
          .finally(() => this.resolvePending())
      }, renderFlushDelay(this.lastFlushAt, Date.now()))
    }

    return done
  }

  private isCurrentRenderFlushed(): boolean {
    return this.isScreenFlushed(this.currentScreen)
  }

  private isScreenFlushed(screen: GlassesScreen): boolean {
    return screen.text === this.lastRender
  }

  private async flushScreen(screen: GlassesScreen): Promise<void> {
    await this.bridge.textContainerUpgrade(
      new TextContainerUpgrade({
        containerID: TEXT_CONTAINER_ID,
        containerName: TEXT_CONTAINER_NAME,
        content: screen.text,
      }),
    )
    this.lastRender = screen.text
  }

  private resolvePending() {
    const pending = this.resolvers
    this.resolvers = []
    for (const resolve of pending) resolve()
  }
}

function fitScreen(parts: [string, string, string], measure: MeasureFn): string {
  const [header, body, footer] = parts
  return `${fitSingleLine(truncateLine(header), measure)}\n${body.slice(0, 1700)}\n${fitSingleLine(truncateLine(footer), measure)}`
}

export function renderEditDraft(draft: string, offset: number, composing: string | undefined): string {
  const safeOffset = clamp(offset, 0, draft.length)
  const pending = composing ? `[${composing}]` : ''
  return `${draft.slice(0, safeOffset)}▌${pending}${draft.slice(safeOffset)}`
}

export function renderFlushDelay(lastFlushAt: number, now: number): number {
  return Math.max(0, 120 - (now - lastFlushAt))
}

export function paginateEdit(text: string, measure: MeasureFn = createPretextMeasure(), box = EDIT_BODY_BOX): EditPage[] {
  const maxLines = maxLinesFor(box)
  const units = editLineUnits(text, measure, box)
  const pages: EditPage[] = []
  let current: EditLineUnit[] = []

  for (const unit of units) {
    if (current.length > 0 && current.length >= maxLines) {
      pages.push(createEditPage(current))
      current = []
    }

    current.push(unit)
  }

  if (current.length > 0) pages.push(createEditPage(current))
  if (pages.length === 0) pages.push({ text: '', start: 0, end: 0 })
  return pages
}

export interface EditLineUnit {
  text: string
  start: number
  end: number
}

export function editLineUnits(text: string, measure: MeasureFn = createPretextMeasure(), box = EDIT_BODY_BOX): EditLineUnit[] {
  const physical = physicalLines(text)
  const units: EditLineUnit[] = []

  for (const line of physical) {
    if (line.text.length === 0 || measuredLines(line.text, box.widthPx, measure) <= 1) {
      units.push(line)
      continue
    }

    units.push(...splitLongEditLine(line, box.widthPx, measure))
  }

  if (units.length === 0) units.push({ text: '', start: 0, end: 0 })
  return units
}

export function moveOffsetByG2Line(text: string, offset: number, delta: number, measure: MeasureFn = createPretextMeasure()): number {
  const units = editLineUnits(text, measure)
  const currentLine = lineOfOffset(units, offset)
  const targetLine = clamp(currentLine + delta, 0, Math.max(0, units.length - 1))
  const current = units[currentLine] ?? { text: '', start: 0, end: 0 }
  const target = units[targetLine] ?? current
  const column = clamp(offset, current.start, current.end) - current.start
  return clamp(Math.min(target.start + column, target.end), 0, text.length)
}

function physicalLines(text: string): Array<{ text: string; start: number; end: number }> {
  if (text.length === 0) return [{ text: '', start: 0, end: 0 }]

  const lines: Array<{ text: string; start: number; end: number }> = []
  let start = 0

  while (start < text.length) {
    const newline = text.indexOf('\n', start)
    if (newline === -1) {
      lines.push({ text: text.slice(start), start, end: text.length })
      break
    }

    lines.push({ text: text.slice(start, newline), start, end: newline + 1 })
    start = newline + 1
  }

  if (text.endsWith('\n')) lines.push({ text: '', start: text.length, end: text.length })
  return lines
}

function splitLongEditLine(
  line: { text: string; start: number; end: number },
  widthPx: number,
  measure: MeasureFn,
): EditLineUnit[] {
  const units: EditLineUnit[] = []
  let localStart = 0

  while (localStart < line.text.length) {
    const remaining = line.text.slice(localStart)
    const length = fittingPrefixLength(remaining, 1, widthPx, measure)
    const chunk = remaining.slice(0, length)
    const isLast = localStart + length >= line.text.length
    units.push({
      text: chunk,
      start: line.start + localStart,
      end: isLast ? line.end : line.start + localStart + length,
    })
    localStart += length
  }

  return units
}

function fittingPrefixLength(text: string, maxLines: number, widthPx: number, measure: MeasureFn): number {
  let low = 1
  let high = text.length
  let best = 1

  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    if (measuredLines(text.slice(0, mid), widthPx, measure) <= maxLines) {
      best = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }

  return best
}

function createEditPage(units: EditLineUnit[]): EditPage {
  return {
    text: units.map(unit => unit.text).join('\n'),
    start: units[0].start,
    end: units.at(-1)?.end ?? units[0].end,
  }
}

function lineWindowText(units: EditLineUnit[], top: number): string {
  const lines = units.slice(top, top + LIST_BODY_ROWS).map(unit => unit.text)
  while (lines.length < LIST_BODY_ROWS) lines.push('')
  return lines.join('\n')
}

function effectiveTopLine(scrollLine: number | null, cursorLine: number, totalLines: number): number {
  const maxTop = Math.max(0, totalLines - LIST_BODY_ROWS)
  if (scrollLine !== null) return clamp(scrollLine, 0, maxTop)
  return clamp(cursorLine - LIST_BODY_ROWS + 1, 0, maxTop)
}

function lineOfOffset(units: EditLineUnit[], offset: number): number {
  if (units.length === 0) return 0
  const bounded = clamp(offset, 0, units.at(-1)?.end ?? 0)
  const exact = units.findIndex(unit => bounded >= unit.start && bounded < unit.end)
  if (exact >= 0) return exact
  return units.length - 1
}

function measuredLines(text: string, widthPx: number, measure: MeasureFn): number {
  return Math.max(1, measure(text, widthPx).lineCount)
}

function maxLinesFor(box: PaginateBox): number {
  return Math.max(1, Math.floor(box.heightPx / box.lineHeightPx))
}

function editStatus(state: EditState): string {
  if (state.status === 'conflict') return '!conflict'
  if (state.status === 'error') return '!error'
  if (state.status === 'saving') return 'saving'
  if (state.status === 'confirm-discard') return 'discard?'
  return state.isNew ? 'new' : ''
}

function formatImeCandidates(candidates: string[], selected: number): string {
  const parts = candidates.slice(0, 9).map((candidate, index) => {
    const label = `${index + 1}:${candidate}`
    return index === selected ? `[${label}]` : label
  })
  return truncateLine(parts.join(' '))
}

function truncateListItemLabel(label: string, suffix: string): string {
  const full = `${label}${suffix}`
  if (utf8ByteLength(full) <= LIST_ITEM_NAME_LIMIT_BYTES) return full

  const suffixBytes = utf8ByteLength(suffix)
  const markerBytes = utf8ByteLength(TRUNCATION_MARKER)
  const labelBudget = Math.max(0, LIST_ITEM_NAME_LIMIT_BYTES - suffixBytes - markerBytes)
  let truncated = ''

  for (const char of label) {
    if (utf8ByteLength(`${truncated}${char}`) > labelBudget) break
    truncated += char
  }

  return `${truncated}${TRUNCATION_MARKER}${suffix}`
}

function truncateLine(line: string): string {
  return line.length <= LABEL_LIMIT ? line : `${line.slice(0, LABEL_LIMIT - 3)}...`
}

function utf8ByteLength(text: string): number {
  return TEXT_ENCODER.encode(text).byteLength
}

function compactPath(path: string): string {
  if (!path) return '/'
  return truncateLine(path)
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(max, Math.max(min, value))
}
