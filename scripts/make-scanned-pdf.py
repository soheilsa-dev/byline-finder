"""Make an image-only (scanned-style) report PDF for the OCR test. Usage: python make-scanned-pdf.py out.pdf"""
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W, H = 1654, 2339  # A4 at 200 dpi
img = Image.new('L', (W, H), 255)
d = ImageDraw.Draw(img)
def font(size):
    for f in ('arialbd.ttf', 'arial.ttf', 'DejaVuSans.ttf'):
        try: return ImageFont.truetype(f, size)
        except OSError: pass
    return ImageFont.load_default()
d.text((150, 300), 'Annual Survey of', font=font(90), fill=0)
d.text((150, 410), 'Community Gardens', font=font(90), fill=0)
d.text((150, 620), 'Prepared by: Fiona Gallagher and Tomasz Nowak', font=font(42), fill=0)
d.text((150, 700), 'Published: April 2019', font=font(42), fill=0)
d.text((150, 2100), 'Scanned copy', font=font(30), fill=60)
img = img.rotate(0.4, fillcolor=255).filter(ImageFilter.GaussianBlur(0.6))  # slight skew/blur like a scan
img.save(sys.argv[1], 'PDF', resolution=200)
