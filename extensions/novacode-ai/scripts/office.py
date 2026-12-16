# Shilo. Licensed under the MIT License.
# Creates and reads .docx / .pdf / .xlsx files. Request JSON on stdin, one JSON result on stdout.
# Request: {"action": "write"|"read", "path": str, "content": str}  (content: markdown, or JSON for xlsx)
import json
import os
import re
import sys

MAX_ROWS, MAX_COLS, MAX_CHARS = 200, 30, 60000


def split_row(line):
    """Cells of a markdown table row; `\\|` stays a literal pipe."""
    body = line.strip()[1:]
    if body.endswith('|') and not body.endswith('\\|'):
        body = body[:-1]
    cells = re.split(r'(?<!\\)\|', body)
    return [c.strip().replace('\\|', '|') for c in cells]


def parse_markdown(text):
    """Returns blocks: (kind, ...) with kind in h, p, li, table, code, quote, toc, break.
    li: ('li', text, ordered, level). Comment markers: <!-- toc --> and <!-- pagebreak -->."""
    blocks, para, lines = [], [], text.replace('\r\n', '\n').split('\n')

    def flush():
        if para:
            blocks.append(('p', ' '.join(para)))
            para.clear()

    i = 0
    while i < len(lines):
        line = lines[i]
        marker = line.strip().lower()
        if line.strip().startswith('```'):
            flush()
            code, i = [], i + 1
            while i < len(lines) and not lines[i].strip().startswith('```'):
                code.append(lines[i])
                i += 1
            blocks.append(('code', '\n'.join(code)))
        elif marker in ('<!-- toc -->', '[toc]'):
            flush()
            blocks.append(('toc',))
        elif marker in ('<!-- pagebreak -->', '\\pagebreak', '\\newpage'):
            flush()
            blocks.append(('break',))
        elif re.fullmatch(r'(-{3,}|\*{3,}|_{3,})', line.strip()):
            flush()  # horizontal rule: a section separator, nothing to draw
        elif line.strip().startswith('|'):
            flush()
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                cells = split_row(lines[i])
                if not all(re.fullmatch(r':?-{2,}:?', c) for c in cells if c) or not any(cells):
                    rows.append(cells)
                i += 1
            i -= 1
            blocks.append(('table', [r for r in rows if any(r)]))
        elif line.lstrip().startswith('>'):
            flush()
            quote = []
            while i < len(lines) and lines[i].lstrip().startswith('>'):
                quote.append(re.sub(r'^\s*>\s?', '', lines[i]))
                i += 1
            i -= 1
            # Lines of a quote: each "- item" or paragraph is kept as its own line.
            items, current = [], []
            for q in quote:
                if not q.strip():
                    if current:
                        items.append(' '.join(current))
                        current = []
                elif re.match(r'^\s*([-*•]|\d+[.)])\s+', q):
                    if current:
                        items.append(' '.join(current))
                    current = [q.strip()]
                else:
                    current.append(q.strip())
            if current:
                items.append(' '.join(current))
            blocks.append(('quote', items))
        elif (m := re.match(r'^(#{1,6})\s+(.*?)\s*#*\s*$', line)):
            flush()
            blocks.append(('h', len(m.group(1)), m.group(2).strip()))
        elif (m := re.match(r'^(\s*)[-*•+]\s+(.*)$', line)):
            flush()
            blocks.append(('li', m.group(2), False, min(len(m.group(1).replace('\t', '    ')) // 2, 2)))
        elif (m := re.match(r'^(\s*)\d+[.)]\s+(.*)$', line)):
            flush()
            blocks.append(('li', m.group(2), True, min(len(m.group(1).replace('\t', '    ')) // 2, 2)))
        elif not line.strip():
            flush()
        elif blocks and blocks[-1][0] == 'li' and not para and line.startswith((' ', '\t')):
            kind, body, ordered, level = blocks[-1]  # continuation line of a list item
            blocks[-1] = (kind, f'{body} {line.strip()}', ordered, level)
        else:
            para.append(line.strip())
        i += 1
    flush()
    return blocks


INLINE = re.compile(r'(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|(?<![\w*])\*[^*\s][^*]*\*(?![\w*])|(?<![\w_])_[^_\s][^_]*_(?![\w_]))')


def inline_runs(text):
    """Splits on **bold**, *italic*, `code` and [links](url): list of (text, bold, italic, code, url)."""
    runs = []
    for seg in INLINE.split(text):
        if not seg:
            continue
        if (seg.startswith('**') and seg.endswith('**') or seg.startswith('__') and seg.endswith('__')) and len(seg) > 4:
            runs.append((seg[2:-2], True, False, False, None))
        elif seg.startswith('`') and seg.endswith('`') and len(seg) > 2:
            runs.append((seg[1:-1], False, False, True, None))
        elif (m := re.fullmatch(r'\[([^\]]+)\]\(([^)\s]+)\)', seg)):
            runs.append((m.group(1), False, False, False, m.group(2)))
        elif len(seg) > 2 and seg[0] == seg[-1] and seg[0] in '*_' and INLINE.fullmatch(seg):
            runs.append((seg[1:-1], False, True, False, None))
        else:
            runs.append((seg, False, False, False, None))
    return runs


# Word theme of the generated documents: sober, readable, printable.
ACCENT, ACCENT_LIGHT, TEXT_DARK, MUTED = '1F3A5F', 'E8EEF5', '1F2328', '5B6470'
BODY_FONT, MONO_FONT = 'Calibri', 'Consolas'


# Children of w:pPr / w:tcPr that must come after w:shd (OOXML order; Word rejects files that break it).
_AFTER_SHD_P = ('w:tabs', 'w:suppressAutoHyphens', 'w:kinsoku', 'w:wordWrap', 'w:overflowPunct', 'w:topLinePunct', 'w:autoSpaceDE', 'w:autoSpaceDN', 'w:bidi', 'w:adjustRightInd', 'w:snapToGrid', 'w:spacing', 'w:ind', 'w:contextualSpacing', 'w:mirrorIndents', 'w:suppressOverlap', 'w:jc', 'w:textDirection', 'w:textAlignment', 'w:textboxTightWrap', 'w:outlineLvl', 'w:divId', 'w:cnfStyle', 'w:rPr', 'w:sectPr', 'w:pPrChange')
_AFTER_SHD_TC = ('w:noWrap', 'w:tcMar', 'w:textDirection', 'w:tcFitText', 'w:vAlign', 'w:hideMark', 'w:headers', 'w:cellIns', 'w:cellDel', 'w:cellMerge', 'w:tcPrChange')


def _shade(element, fill, left_bar=None):
    """Background colour of a paragraph or a table cell (optionally a coloured bar on the left of a paragraph)."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    cell = element.tag.endswith('}tc')
    props = element.get_or_add_tcPr() if cell else element.get_or_add_pPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), fill)
    props.insert_element_before(shd, *(_AFTER_SHD_TC if cell else _AFTER_SHD_P))
    if left_bar and not cell:
        border, left = OxmlElement('w:pBdr'), OxmlElement('w:left')
        for key, value in (('w:val', 'single'), ('w:sz', '18'), ('w:space', '6'), ('w:color', left_bar)):
            left.set(qn(key), value)
        border.append(left)
        shd.addprevious(border)  # w:pBdr comes right before w:shd


def _field(paragraph, instruction, placeholder=''):
    """Inserts a Word field (PAGE, NUMPAGES, TOC…) computed by Word when the document opens."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    def char(kind):
        run = paragraph.add_run()
        fld = OxmlElement('w:fldChar')
        fld.set(qn('w:fldCharType'), kind)
        run._r.append(fld)
    char('begin')
    run = paragraph.add_run()
    instr = OxmlElement('w:instrText')
    instr.set(qn('xml:space'), 'preserve')
    instr.text = f' {instruction} '
    run._r.append(instr)
    char('separate')
    paragraph.add_run(placeholder)
    char('end')


def _hyperlink(paragraph, text, url):
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    if not re.match(r'^(https?://|mailto:)', url):
        run = paragraph.add_run(text)  # local or relative target: plain text, nothing to open
        return run
    rel = paragraph.part.relate_to(url, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', is_external=True)
    link = OxmlElement('w:hyperlink')
    link.set(qn('r:id'), rel)
    run = OxmlElement('w:r')
    props = OxmlElement('w:rPr')
    color = OxmlElement('w:color')
    color.set(qn('w:val'), '0563C1')
    underline = OxmlElement('w:u')
    underline.set(qn('w:val'), 'single')
    props.append(color)
    props.append(underline)
    run.append(props)
    t = OxmlElement('w:t')
    t.text = text
    t.set(qn('xml:space'), 'preserve')
    run.append(t)
    link.append(run)
    paragraph._p.append(link)
    return None


def _add_inline(paragraph, text, size=None, color=None, bold_all=False):
    from docx.shared import Pt, RGBColor
    for t, bold, italic, code, url in inline_runs(text):
        if url:
            run = _hyperlink(paragraph, t, url)
            if run is None:
                continue
        else:
            run = paragraph.add_run(t)
        run.bold = (bold or bold_all) or None
        run.italic = italic or None
        if code:
            run.font.name = MONO_FONT
            run.font.size = Pt((size or 10.5) - 1)
            run.font.color.rgb = RGBColor.from_string('8B1E3F')
        elif size:
            run.font.size = Pt(size)
        if color and not code:
            run.font.color.rgb = RGBColor.from_string(color)


def _setup_styles(doc):
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor
    section = doc.sections[0]
    section.page_height, section.page_width = Cm(29.7), Cm(21.0)
    section.left_margin = section.right_margin = Cm(2.2)
    section.top_margin, section.bottom_margin = Cm(2.0), Cm(2.0)
    styles = doc.styles
    normal = styles['Normal']
    normal.font.name, normal.font.size = BODY_FONT, Pt(10.5)
    normal.font.color.rgb = RGBColor.from_string(TEXT_DARK)
    normal.element.rPr.rFonts.set(qn('w:eastAsia'), BODY_FONT)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.15
    for level, (size, before, after) in {1: (17, 18, 8), 2: (13.5, 14, 6), 3: (11.5, 10, 4), 4: (10.5, 8, 3)}.items():
        style = styles[f'Heading {level}']
        style.font.name, style.font.size, style.font.bold = BODY_FONT, Pt(size), True
        style.font.color.rgb = RGBColor.from_string(ACCENT if level < 4 else TEXT_DARK)
        style.paragraph_format.space_before, style.paragraph_format.space_after = Pt(before), Pt(after)
        style.paragraph_format.keep_with_next = True
    title = styles['Title']
    title.font.name, title.font.size, title.font.bold = BODY_FONT, Pt(26), True
    title.font.color.rgb = RGBColor.from_string(ACCENT)
    title.paragraph_format.space_after = Pt(6)
    subtitle = styles['Subtitle']
    subtitle.font.name, subtitle.font.size, subtitle.font.italic = BODY_FONT, Pt(13), False
    subtitle.font.color.rgb = RGBColor.from_string(MUTED)
    # Footer: page X / Y, right aligned.
    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    for part in (('PAGE', '1'), None, ('NUMPAGES', '1')):
        if part is None:
            footer.add_run(' / ')
        else:
            _field(footer, *part)
    for run in footer.runs:
        run.font.size, run.font.color.rgb = Pt(8.5), RGBColor.from_string(MUTED)


def _ask_update_fields(doc):
    """Word recomputes the table of contents when the document opens."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    settings = doc.settings.element
    update = OxmlElement('w:updateFields')
    update.set(qn('w:val'), 'true')
    # Schema order: w:updateFields comes before these settings (Word rejects a misplaced element).
    successors = ('w:hdrShapeDefaults', 'w:footnotePr', 'w:endnotePr', 'w:compat', 'w:docVars', 'w:rsids', 'm:mathPr', 'w:attachedSchema', 'w:themeFontLang', 'w:clrSchemeMapping', 'w:doNotIncludeSubdocsInStats', 'w:doNotAutoCompressPictures', 'w:forceUpgrade', 'w:captions', 'w:readModeInkLockDown', 'w:smartTagType', 'w:schemaLibrary', 'w:shapeDefaults', 'w:doNotEmbedSmartTags', 'w:decimalSymbol', 'w:listSeparator')
    following = next((child for child in settings if any(child.tag == qn(name) for name in successors)), None)
    if following is not None:
        following.addprevious(update)
    else:
        settings.append(update)


def _add_table(doc, rows):
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt
    cols = max(len(r) for r in rows)
    table = doc.add_table(rows=len(rows), cols=cols)
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    # Column widths proportional to the longest text of each column (bounded), on the usable width.
    lengths = [max(min(len(r[c]) if c < len(r) else 0, 60) for r in rows) + 4 for c in range(cols)]
    usable = 16.6
    widths = [Cm(usable * n / sum(lengths)) for n in lengths]
    for r, row in enumerate(rows):
        for c in range(cols):
            cell = table.cell(r, c)
            cell.width = widths[c]
            paragraph = cell.paragraphs[0]
            paragraph.paragraph_format.space_after = Pt(1)
            paragraph.paragraph_format.line_spacing = 1.0
            value = row[c] if c < len(row) else ''
            # "<br>" inside a cell: line breaks (several values in one cell).
            for k, piece in enumerate(re.split(r'\s*<br\s*/?>\s*', value)):
                if k:
                    paragraph = cell.add_paragraph()
                    paragraph.paragraph_format.space_after = Pt(1)
                _add_inline(paragraph, piece, size=9, color='FFFFFF' if r == 0 else None, bold_all=r == 0)
            if r == 0:
                _shade(cell._tc, ACCENT)
            elif r % 2 == 0:
                _shade(cell._tc, 'F5F7FA')
    header = table.rows[0]._tr.get_or_add_trPr()
    repeat = OxmlElement('w:tblHeader')
    repeat.set(qn('w:val'), 'true')
    header.append(repeat)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def write_docx(path, text):
    from docx import Document
    from docx.enum.text import WD_BREAK
    from docx.shared import Cm, Pt, RGBColor
    doc = Document()
    _setup_styles(doc)
    blocks = parse_markdown(text)
    # The first level-1 heading is the document title; an italic or plain paragraph right after is its subtitle.
    heads = [b for b in blocks if b[0] == 'h']
    title_level = min((b[1] for b in heads), default=1)
    single_top = sum(1 for b in heads if b[1] == title_level) == 1
    shift = 1 if single_top and len(heads) > 1 else 0  # "# Title" then "##" sections: ## becomes Heading 1
    has_toc = any(b[0] == 'toc' for b in blocks)
    numbered = None
    for index, block in enumerate(blocks):
        kind = block[0]
        if kind == 'h':
            level = block[1] - title_level + 1 - shift
            if shift and block[1] == title_level and index == next(i for i, b in enumerate(blocks) if b[0] == 'h'):
                p = doc.add_paragraph(style='Title')
                _add_inline(p, block[2])
                nxt = blocks[index + 1] if index + 1 < len(blocks) else None
                if nxt and nxt[0] == 'p' and len(nxt[1]) < 220:
                    blocks[index + 1] = ('subtitle', nxt[1])
                continue
            p = doc.add_heading(level=max(1, min(level, 4)))
            _add_inline(p, block[2])
        elif kind == 'subtitle':
            p = doc.add_paragraph(style='Subtitle')
            _add_inline(p, block[1].strip('*_') if re.fullmatch(r'[*_][^*_].*[*_]', block[1]) else block[1])
            p.paragraph_format.space_after = Pt(14)
        elif kind == 'p':
            _add_inline(doc.add_paragraph(), block[1])
        elif kind == 'li':
            _, body, ordered, level = block
            style = ('List Number' if ordered else 'List Bullet') + ('' if level == 0 else f' {level + 1}')
            p = doc.add_paragraph(style=style)
            p.paragraph_format.space_after = Pt(2)
            # "Label : text" items: the label in bold, as a definition list.
            m = re.match(r'^([^:*`\[]{2,40}?)\s*:\s+(.+)$', body)
            if m and not ordered and not body.startswith('**'):
                _add_inline(p, f'**{m.group(1)}** : {m.group(2)}')
            else:
                _add_inline(p, body)
        elif kind == 'code':
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Cm(0.3)
            _shade(p._p, 'F3F4F6')
            run = p.add_run(block[1])
            run.font.name, run.font.size = MONO_FONT, Pt(8.5)
        elif kind == 'quote':
            for k, item in enumerate(block[1]):
                p = doc.add_paragraph()
                p.paragraph_format.left_indent = Cm(0.4)
                p.paragraph_format.space_after = Pt(0 if k < len(block[1]) - 1 else 8)
                _shade(p._p, ACCENT_LIGHT, left_bar=ACCENT)
                bullet = re.match(r'^([-*•]|\d+[.)])\s+(.*)$', item)
                _add_inline(p, ('• ' + bullet.group(2)) if bullet else item)
        elif kind == 'table' and block[1]:
            _add_table(doc, block[1])
        elif kind == 'toc':
            p = doc.add_paragraph()
            run = p.add_run('Sommaire')
            run.bold, run.font.size = True, Pt(13)
            run.font.color.rgb = RGBColor.from_string(ACCENT)
            _field(doc.add_paragraph(), 'TOC \\o "1-3" \\h \\z \\u', 'Le sommaire se met à jour à l\'ouverture (ou clic droit > Mettre à jour les champs).')
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        elif kind == 'break':
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
    if has_toc:
        _ask_update_fields(doc)
    doc.core_properties.title = next((b[2] for b in blocks if b[0] == 'h'), '')[:200]
    doc.save(path)


def write_pdf(path, text):
    from xml.sax.saxutils import escape
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import cm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import ListFlowable, ListItem, Paragraph, Preformatted, SimpleDocTemplate, Spacer, Table, TableStyle

    body, bold, mono = 'Helvetica', 'Helvetica-Bold', 'Courier'
    base = '/System/Library/Fonts/Supplemental/'
    try:  # TrueType fonts cover more characters than the built-in Latin-1 ones
        pdfmetrics.registerFont(TTFont('ShiloBody', base + 'Arial.ttf'))
        pdfmetrics.registerFont(TTFont('ShiloBold', base + 'Arial Bold.ttf'))
        pdfmetrics.registerFont(TTFont('ShiloMono', base + 'Courier New.ttf'))
        pdfmetrics.registerFontFamily('ShiloBody', normal='ShiloBody', bold='ShiloBold', italic='ShiloBody', boldItalic='ShiloBold')
        body, bold, mono = 'ShiloBody', 'ShiloBold', 'ShiloMono'
    except Exception:
        pass

    styles = getSampleStyleSheet()
    normal = ParagraphStyle('n', parent=styles['BodyText'], fontName=body, fontSize=10.5, leading=15)
    heads = {n: ParagraphStyle(f'h{n}', parent=normal, fontName=bold, fontSize=s, leading=s + 5, spaceBefore=10, spaceAfter=4)
             for n, s in {1: 20, 2: 16, 3: 13, 4: 11.5, 5: 11, 6: 10.5}.items()}
    code_style = ParagraphStyle('c', parent=normal, fontName=mono, fontSize=8.5, leading=11, backColor=colors.whitesmoke, borderPadding=4)

    def rich(t):
        out = ''
        for seg, is_bold, is_italic, is_code, url in inline_runs(t):
            seg = escape(seg)
            if is_code:
                seg = f'<font name="{mono}">{seg}</font>'
            elif is_bold:
                seg = f'<b>{seg}</b>'
            elif is_italic:
                seg = f'<i>{seg}</i>'
            if url and re.match(r'^(https?://|mailto:)', url):
                seg = f'<link href="{escape(url)}" color="#0563C1">{seg}</link>'
            out += seg
        return out

    story, pending = [], []

    def flush_list():
        if pending:
            ordered = pending[0][1]
            story.append(ListFlowable([ListItem(Paragraph(rich(t), normal)) for t, _ in pending],
                                      bulletType='1' if ordered else 'bullet', leftIndent=16))
            pending.clear()

    for block in parse_markdown(text):
        if block[0] != 'li':
            flush_list()
        kind = block[0]
        if kind == 'h':
            story.append(Paragraph(rich(block[2]), heads[block[1]]))
        elif kind == 'p':
            story.append(Paragraph(rich(block[1]), normal))
            story.append(Spacer(1, 4))
        elif kind == 'li':
            if pending and pending[0][1] != block[2]:
                flush_list()
            pending.append((block[1], block[2]))
        elif kind == 'code':
            story.append(Preformatted(block[1], code_style))
        elif kind == 'quote':
            quote_style = ParagraphStyle('q', parent=normal, backColor=colors.HexColor('#E8EEF5'), borderPadding=5, leftIndent=6)
            story += [Paragraph(rich(item), quote_style) for item in block[1]] + [Spacer(1, 8)]
        elif kind == 'break':
            from reportlab.platypus import PageBreak
            story.append(PageBreak())
        elif kind == 'table' and block[1]:
            cols = max(len(r) for r in block[1])
            cell = ParagraphStyle('t', parent=normal, fontSize=9, leading=12)
            data = [[Paragraph('<br/>'.join(rich(piece) for piece in re.split(r'\s*<br\s*/?>\s*', row[c])) if c < len(row) else '', cell) for c in range(cols)] for row in block[1]]
            table = Table(data, repeatRows=1)
            table.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 0.5, colors.grey), ('BACKGROUND', (0, 0), (-1, 0), colors.lightgrey), ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
            story += [table, Spacer(1, 8)]
    flush_list()
    SimpleDocTemplate(path, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=2 * cm, bottomMargin=2 * cm).build(story or [Paragraph(' ', normal)])


def sheets_from_content(text):
    """JSON {"sheets":[{"name","rows"}]} (or a bare list of rows), else markdown tables."""
    try:
        data = json.loads(text)
        if isinstance(data, list):
            data = {'sheets': [{'name': 'Feuille1', 'rows': data}]}
        return [(str(s.get('name', f'Feuille{i + 1}'))[:31], s.get('rows', [])) for i, s in enumerate(data['sheets'])]
    except (ValueError, KeyError, TypeError, AttributeError):
        tables = [b[1] for b in parse_markdown(text) if b[0] == 'table']
        if not tables:
            raise ValueError('Contenu xlsx invalide : fournir du JSON {"sheets":[{"name":"…","rows":[[…]]}]} ou un tableau markdown.')
        return [(f'Feuille{i + 1}', rows) for i, rows in enumerate(tables)]


def write_xlsx(path, text):
    from openpyxl import Workbook
    from openpyxl.styles import Font
    from openpyxl.utils import get_column_letter
    wb = Workbook()
    wb.remove(wb.active)
    for name, rows in sheets_from_content(text):
        ws = wb.create_sheet(re.sub(r'[\\/*?:\[\]]', '-', name) or 'Feuille')
        widths = {}
        for r, row in enumerate(rows, start=1):
            for c, value in enumerate(row, start=1):
                ws.cell(row=r, column=c, value=value)  # strings starting with "=" stay formulas
                widths[c] = max(widths.get(c, 8), min(len(str(value)) + 2, 60))
        for c, w in widths.items():
            ws.column_dimensions[get_column_letter(c)].width = w
        if rows:
            for cell in ws[1]:
                cell.font = Font(bold=True)
            ws.freeze_panes = 'A2'
    wb.save(path)


def read_docx(path):
    from docx import Document
    doc = Document(path)
    out = [p.text for p in doc.paragraphs if p.text.strip()]
    for t, table in enumerate(doc.tables, start=1):
        out.append(f'[Tableau {t}]')
        out += [' | '.join(cell.text.strip() for cell in row.cells) for row in table.rows]
    return '\n'.join(out)


def read_pdf(path):
    from pypdf import PdfReader
    reader = PdfReader(path)
    return '\n\n'.join(f'[Page {i}]\n{(page.extract_text() or "").strip()}' for i, page in enumerate(reader.pages, start=1))


def read_xlsx(path):
    from openpyxl import load_workbook
    wb = load_workbook(path, read_only=True, data_only=True)
    out = []
    for ws in wb.worksheets:
        out.append(f'[Feuille {ws.title}]')
        for r, row in enumerate(ws.iter_rows(values_only=True)):
            if r >= MAX_ROWS:
                out.append('[… lignes suivantes omises]')
                break
            out.append('\t'.join('' if v is None else str(v) for v in row[:MAX_COLS]))
    return '\n'.join(out)


WRITERS = {'.docx': write_docx, '.pdf': write_pdf, '.xlsx': write_xlsx}
READERS = {'.docx': read_docx, '.pdf': read_pdf, '.xlsx': read_xlsx}


def main():
    request = json.loads(sys.stdin.read())
    path, ext = request['path'], os.path.splitext(request['path'])[1].lower()
    if request['action'] == 'write':
        if ext not in WRITERS:
            raise ValueError(f'Format non géré : {ext} (docx, pdf, xlsx).')
        WRITERS[ext](path, request['content'])
        result = f'Fichier créé ({os.path.getsize(path)} octets).'
    else:
        if ext not in READERS:
            raise ValueError(f'Format non géré : {ext} (docx, pdf, xlsx).')
        result = READERS[ext](path)[:MAX_CHARS]
    print(json.dumps({'ok': True, 'message': result}))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:  # report a short message, never a stack with paths
        print(json.dumps({'ok': False, 'message': f'{type(error).__name__}: {str(error)[:300]}'}))
