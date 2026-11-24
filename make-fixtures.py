from pathlib import Path
def pdf(path, commands, bookmarks=False):
    stream = commands.encode()
    objects = [b'<< /Type /Catalog /Pages 2 0 R' + (b' /Outlines 6 0 R' if bookmarks else b'') + b' >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>', b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', f'<< /Length {len(stream)} >>\nstream\n'.encode()+stream+b'\nendstream']
    if bookmarks:
        objects[1] = b'<< /Type /Pages /Kids [3 0 R 9 0 R] /Count 2 >>'
        appendix = b'BT /F1 24 Tf 55 690 Td (Appendix) Tj ET'
        objects += [
            b'<< /Type /Outlines /First 7 0 R /Last 8 0 R /Count 2 >>',
            b'<< /Title (Chapter One) /Parent 6 0 R /Next 8 0 R /Dest [3 0 R /Fit] >>',
            b'<< /Title (Appendix) /Parent 6 0 R /Prev 7 0 R /Dest [9 0 R /Fit] >>',
            b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 10 0 R >>',
            f'<< /Length {len(appendix)} >>\nstream\n'.encode()+appendix+b'\nendstream'
        ]
    content=b'%PDF-1.4\n'
    offsets=[]
    for i,obj in enumerate(objects,1):
        offsets.append(len(content))
        content+=f'{i} 0 obj\n'.encode()+obj+b'\nendobj\n'
    start=len(content)
    content+=f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'.encode()
    for offset in offsets:
        content+=f'{offset:010d} 00000 n \n'.encode()
    content+=f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF'.encode()
    Path(path).write_bytes(content)
Path('fixtures').mkdir(exist_ok=True)
pdf('fixtures/reading.pdf', 'BT /F1 26 Tf 55 690 Td (The Reading Room) Tj /F1 18 Tf 0 -60 Td (The first sentence crosses) Tj 0 -24 Td (the line. The next sentence starts here. Ordinary text.) Tj ET', True)
pdf('fixtures/no-text.pdf','q 300 0 0 260 60 400 cm BI /W 2 /H 2 /CS /RGB /BPC 8 /F /AHx ID D4DDCCD4DDCC675C47675C47> EI Q')
Path('fixtures/reading.md').write_text('# The Reading Room\n\nThe first sentence crosses the line. The next sentence starts here. Ordinary text.\n\n## Appendix\n\nThis is a **Markdown** document.\n')
