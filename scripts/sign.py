"""Puts one signature on one document. Used by sign.ps1; needs pypdfium2 and Pillow (pip install pypdfium2 pillow).
  sign.py preview <doc> <page> <x,y,w,h> <out.png>
  sign.py stamp   <doc> <page> <x,y,w,h> <signature.png> <out>
The spot is in fractions of the page (0..1) from its top left corner. PDF, PNG and JPG. The original is never changed."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw
import pypdfium2 as pdfium


def fit(sig, w, h):
    k = min(w / sig.width, h / sig.height)
    return sig.width * k, sig.height * k


def main():
    mode, doc, page = sys.argv[1], Path(sys.argv[2]), int(sys.argv[3])
    x, y, w, h = (float(v) for v in sys.argv[4].split(","))
    if not (0 <= x < 1 and 0 <= y < 1 and 0 < w <= 1 - x + 1e-6 and 0 < h <= 1 - y + 1e-6):
        sys.exit("the spot must lie inside the page")
    pdf = pdfium.PdfDocument(str(doc)) if doc.suffix.lower() == ".pdf" else None
    if pdf and not 1 <= page <= len(pdf):
        sys.exit(f"the document has {len(pdf)} pages")
    if mode == "preview":
        im = (pdf[page - 1].render(scale=1.6).to_pil() if pdf else Image.open(doc)).convert("RGB")
        W, H = im.size
        # show the part of the page around the spot, at full width, so it can be read
        top = max(0, min(int((y + h / 2) * H - W * 0.3), H - int(W * 0.6)))
        ImageDraw.Draw(im).rectangle([x * W, y * H, (x + w) * W, (y + h) * H], outline=(79, 163, 224), width=max(3, W // 300))
        im.crop((0, top, W, min(H, top + int(W * 0.6)))).save(sys.argv[5])
        return
    sig, out = Image.open(sys.argv[5]).convert("RGBA"), sys.argv[6]
    if pdf:
        p = pdf[page - 1]
        if p.get_rotation():
            sys.exit("this page is stored rotated; save it upright first")
        l, b, r, t = p.get_cropbox()
        W, H = r - l, t - b
        sw, sh = fit(sig, w * W, h * H)
        img = pdfium.PdfImage.new(pdf)
        img.set_bitmap(pdfium.PdfBitmap.from_pil(sig))
        img.set_matrix(pdfium.PdfMatrix().scale(sw, sh).translate(l + x * W + (w * W - sw) / 2, t - (y + h) * H + (h * H - sh) / 2))
        p.insert_obj(img)
        p.gen_content()
        pdf.save(out)
    else:
        im = Image.open(doc).convert("RGBA")
        W, H = im.size
        sw, sh = fit(sig, w * W, h * H)
        s = sig.resize((max(1, round(sw)), max(1, round(sh))), Image.LANCZOS)
        im.alpha_composite(s, (round(x * W + (w * W - sw) / 2), round(y * H + (h * H - sh) / 2)))
        im.convert("RGB").save(out, quality=95)


main()
