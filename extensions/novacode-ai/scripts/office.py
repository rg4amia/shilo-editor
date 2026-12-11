# Shilo. Licensed under the MIT License.
# Creates and reads .docx / .pdf / .xlsx files. Request JSON on stdin, one JSON result on stdout.
# Request: {"action": "write"|"read", "path": str, "content": str}  (content: markdown, or JSON for xlsx)
import json
import os
import re
import sys

MAX_ROWS, MAX_COLS, MAX_CHARS = 200, 30, 60000


def parse_markdown(text):
    """Returns blocks: (kind, ...) with kind in h, p, li, table, code."""
    blocks, para, lines = [], [], text.replace('\r\n', '\n').split('\n')

    def flush():
        if para:
            blocks.append(('p', ' '.join(para)))
            para.clear()

    i = 0
    while i < len(lines):
        line = lines[i]
        if line.strip().startswith('```'):
            flush()
            code, i = [], i + 1
            while i < len(lines) and not lines[i].strip().startswith('```'):
                code.append(lines[i])
                i += 1
            blocks.append(('code', '\n'.join(code)))
        elif line.strip().startswith('|'):
            flush()
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                cells = [c.strip() for c in lines[i].strip().strip('|').split('|')]
                if not all(re.fullmatch(r':?-{2,}:?', c) for c in cells):
                    rows.append(cells)
                i += 1
            i -= 1
            blocks.append(('table', rows))
        elif (m := re.match(r'^(#{1,6})\s+(.*)$', line)):
            flush()
            blocks.append(('h', len(m.group(1)), m.group(2).strip()))
        elif (m := re.match(r'^\s*[-*•]\s+(.*)$', line)):
            flush()
            blocks.append(('li', m.group(1), False))
        elif (m := re.match(r'^\s*\d+[.)]\s+(.*)$', line)):
            flush()
            blocks.append(('li', m.group(1), True))
        elif not line.strip():
            flush()
        else:
            para.append(line.strip())
        i += 1
    flush()
    return blocks


def inline_runs(text):
    """Splits on **bold** and `code`: list of (text, bold, code)."""
    runs = []
    for seg in re.split(r'(\*\*[^*]+\*\*|`[^`]+`)', text):
        if seg.startswith('**') and seg.endswith('**') and len(seg) > 4:
            runs.append((seg[2:-2], True, False))
        elif seg.startswith('`') and seg.endswith('`') and len(seg) > 2:
            runs.append((seg[1:-1], False, True))
        elif seg:
            runs.append((seg, False, False))
    return runs


def write_docx(path, text):
    from docx import Document
    from docx.shared import Pt
    doc = Document()
    for block in parse_markdown(text):
        kind = block[0]
        if kind == 'h':
            doc.add_heading(block[2], level=min(block[1], 4))
        elif kind in ('p', 'li'):
            style = None
            if kind == 'li':
                style = 'List Number' if block[2] else 'List Bullet'
            p = doc.add_paragraph(style=style)
            for t, bold, code in inline_runs(block[1]):
                run = p.add_run(t)
                run.bold = bold or None
                if code:
                    run.font.name = 'Courier New'
        elif kind == 'code':
            p = doc.add_paragraph()
            run = p.add_run(block[1])
            run.font.name, run.font.size = 'Courier New', Pt(9)
        elif kind == 'table' and block[1]:
            cols = max(len(r) for r in block[1])
            table = doc.add_table(rows=len(block[1]), cols=cols)
            table.style = 'Table Grid'
            for r, row in enumerate(block[1]):
                for c in range(cols):
                    cell = table.cell(r, c)
                    cell.text = row[c] if c < len(row) else ''
                    if r == 0:
                        for run in cell.paragraphs[0].runs:
                            run.bold = True
            doc.add_paragraph()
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
        for seg, is_bold, is_code in inline_runs(t):
            seg = escape(seg)
            out += f'<font name="{mono}">{seg}</font>' if is_code else (f'<b>{seg}</b>' if is_bold else seg)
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
        elif kind == 'table' and block[1]:
            cols = max(len(r) for r in block[1])
            cell = ParagraphStyle('t', parent=normal, fontSize=9, leading=12)
            data = [[Paragraph(rich(row[c]) if c < len(row) else '', cell) for c in range(cols)] for row in block[1]]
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
