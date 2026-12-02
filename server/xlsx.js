// Excel（.xlsx）ファイルを作る（外部ライブラリなし：Node.js の zlib だけ）
// 使う機能：文字・数値のセル、罫線、斜線、塗り、太字・色、結合、列幅、行の高さ、枠の固定、印刷設定
import { crc32, deflateRawSync } from 'node:zlib'

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // XML で使えない制御文字は消す
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')

/** 列番号（0始まり）→ A, B, ..., Z, AA, ... */
export function colName(i) {
  let s = ''
  i += 1
  while (i > 0) {
    const m = (i - 1) % 26
    s = String.fromCharCode(65 + m) + s
    i = Math.floor((i - 1) / 26)
  }
  return s
}

// ---- スタイル ----
// 使いたい見た目を { bold, size, color, fill, align, valign, wrap, border, diagonal, numFmt } で指定すると、
// 自動で styles.xml に登録して番号を返す
class Styles {
  constructor() {
    this.fonts = ['<font><sz val="11"/><name val="游ゴシック"/><family val="3"/><charset val="128"/></font>']
    this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']
    this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>']
    this.numFmts = []
    this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']
    this.cache = new Map()
  }
  #add(list, xml) {
    const i = list.indexOf(xml)
    if (i >= 0) return i
    list.push(xml)
    return list.length - 1
  }
  id(st) {
    if (!st) return 0
    const key = JSON.stringify(st)
    if (this.cache.has(key)) return this.cache.get(key)
    const font = this.#add(
      this.fonts,
      `<font>${st.bold ? '<b/>' : ''}<sz val="${st.size ?? 11}"/>${st.color ? `<color rgb="FF${st.color}"/>` : ''}<name val="游ゴシック"/><family val="3"/><charset val="128"/></font>`,
    )
    const fill = st.fill
      ? this.#add(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${st.fill}"/><bgColor indexed="64"/></patternFill></fill>`)
      : 0
    let border = 0
    if (st.border || st.diagonal || st.top) {
      const side = (w) => (w ? `<color rgb="FF${st.borderColor ?? '555555'}"/>` : '')
      const b = st.border ? 'thin' : null
      const top = st.top ?? b
      const parts = [
        b ? `<left style="${b}">${side(b)}</left>` : '<left/>',
        b ? `<right style="${b}">${side(b)}</right>` : '<right/>',
        top ? `<top style="${top}">${side(top)}</top>` : '<top/>',
        b ? `<bottom style="${b}">${side(b)}</bottom>` : '<bottom/>',
        st.diagonal ? `<diagonal style="thin">${side(true)}</diagonal>` : '<diagonal/>',
      ]
      border = this.#add(this.borders, `<border${st.diagonal ? ' diagonalUp="1"' : ''}>${parts.join('')}</border>`)
    }
    let numFmtId = 0
    if (st.numFmt) {
      const existing = this.numFmts.findIndex((f) => f === st.numFmt)
      numFmtId = 164 + (existing >= 0 ? existing : this.numFmts.push(st.numFmt) - 1)
    }
    const align =
      st.align || st.valign || st.wrap
        ? `<alignment${st.align ? ` horizontal="${st.align}"` : ''} vertical="${st.valign ?? 'center'}"${st.wrap ? ' wrapText="1"' : ''}/>`
        : ''
    const xf = `<xf numFmtId="${numFmtId}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${numFmtId ? ' applyNumberFormat="1"' : ''} applyFont="1"${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''}${align ? ' applyAlignment="1"' : ''}>${align}</xf>`
    const i = this.xfs.push(xf) - 1
    this.cache.set(key, i)
    return i
  }
  xml() {
    const nf = this.numFmts.length
      ? `<numFmts count="${this.numFmts.length}">${this.numFmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>`
      : ''
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      nf +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="標準" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>'
    )
  }
}

/**
 * @typedef {string|number|null|{v: string|number|null, s?: object}} Cell
 * @typedef {{
 *   name: string,
 *   rows: Cell[][],
 *   cols?: number[],            // 列幅（文字数）
 *   heights?: Record<number, number>, // 行番号（0始まり）→ 高さ（pt）
 *   merges?: string[],          // 'A1:I1'
 *   freeze?: { rows?: number, cols?: number },
 *   landscape?: boolean,
 * }} Sheet
 */

function sheetXml(sheet, styles) {
  const rowsXml = sheet.rows
    .map((row, r) => {
      const cells = (row ?? [])
        .map((cell, c) => {
          if (cell === null || cell === undefined) return ''
          const obj = typeof cell === 'object' ? cell : { v: cell }
          const ref = colName(c) + (r + 1)
          const s = styles.id(obj.s)
          const sAttr = s ? ` s="${s}"` : ''
          if (obj.v === null || obj.v === undefined || obj.v === '') return s ? `<c r="${ref}"${sAttr}/>` : ''
          if (typeof obj.v === 'number' && Number.isFinite(obj.v)) return `<c r="${ref}"${sAttr}><v>${obj.v}</v></c>`
          return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${esc(obj.v)}</t></is></c>`
        })
        .join('')
      const h = sheet.heights?.[r]
      return `<row r="${r + 1}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cells}</row>`
    })
    .join('')
  const maxCols = Math.max(1, ...sheet.rows.map((r) => (r ?? []).length))
  const dim = `A1:${colName(maxCols - 1)}${Math.max(1, sheet.rows.length)}`
  const fr = sheet.freeze?.rows ?? 0
  const fc = sheet.freeze?.cols ?? 0
  const pane =
    fr || fc
      ? `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${colName(fc)}${fr + 1}" activePane="${fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight'}" state="frozen"/>`
      : ''
  const cols = sheet.cols?.length
    ? `<cols>${sheet.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : ''
  const merges = sheet.merges?.length
    ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
    : ''
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<dimension ref="${dim}"/>` +
    `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="18"/>' +
    cols +
    `<sheetData>${rowsXml}</sheetData>` +
    merges +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
    `<pageSetup paperSize="9" orientation="${sheet.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>` +
    '</worksheet>'
  )
}

/** xlsx ファイル（Buffer）を作る */
export function buildXlsx(sheets) {
  const styles = new Styles()
  const files = []
  const add = (name, text) => files.push({ name, data: Buffer.from(text, 'utf8') })
  sheets.forEach((sh, i) => add(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh, styles)))
  add(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>',
  )
  add(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
  )
  add(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets>' +
      sheets
        .map((sh, i) => `<sheet name="${esc(sh.name.replace(/[\\/?*[\]:]/g, '').slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('') +
      '</sheets></workbook>',
  )
  add(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>',
  )
  add('xl/styles.xml', styles.xml())
  return zip(files)
}

/** ZIP（deflate）を作る */
function zip(files) {
  const chunks = []
  const central = []
  let offset = 0
  // 1980-01-01 00:00 固定（DOS 形式）
  const dosTime = 0
  const dosDate = (0 << 9) | (1 << 5) | 1
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8')
    const comp = deflateRawSync(f.data)
    const crc = crc32(f.data) >>> 0
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0x0800, 6) // UTF-8 名
    local.writeUInt16LE(8, 8) // deflate
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(comp.length, 18)
    local.writeUInt32LE(f.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, name, comp)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(8, 10)
    cd.writeUInt16LE(dosTime, 12)
    cd.writeUInt16LE(dosDate, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(comp.length, 20)
    cd.writeUInt32LE(f.data.length, 24)
    cd.writeUInt16LE(name.length, 28)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, name)
    offset += local.length + name.length + comp.length
  }
  const cdBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(cdBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, cdBuf, end])
}
