# Small synthetic images for tests/test_image.js (Pillow and NumPy): every pixel follows a formula the test knows.
#   python3 tools/make_image_fixtures.py
import numpy as np
from pathlib import Path
from PIL import Image
out = Path(__file__).resolve().parent.parent / 'tests' / 'fixtures' / 'images'
out.mkdir(parents=True, exist_ok=True)
W, H = 37, 23
y, x = np.mgrid[0:H, 0:W]
g8 = ((x * 7 + y * 13) % 256).astype(np.uint8)
g16 = (x * 1000 + y * 37).astype(np.uint16)
rgb = np.stack([g8, (255 - g8), ((x * 3) % 256).astype(np.uint8)], -1).astype(np.uint8)
Image.fromarray(g8).save(out / 'gray8.png')
Image.fromarray(g16).save(out / 'gray16.png')
Image.fromarray(np.dstack([rgb, ((y * 11) % 256).astype(np.uint8)])).save(out / 'rgba.png')
Image.fromarray(g8).convert('P').save(out / 'palette.png')
Image.fromarray(g16).save(out / 'gray16_lzw.tif', compression='tiff_lzw')
Image.fromarray(rgb).save(out / 'rgb_deflate.tif', compression='tiff_adobe_deflate')
Image.fromarray((x * 0.5 - y * 0.25).astype(np.float32)).save(out / 'float32.tif')
Image.fromarray(g8).save(out / 'gray8_packbits.tif', compression='packbits')
Image.fromarray(rgb).save(out / 'rgb.bmp')
print('wrote', sorted(p.name for p in out.iterdir()))
# a colour JPEG (decoded by the browser in tests/browser_images.js): left half red, right half blue
jp = np.zeros((H, W, 3), np.uint8); jp[:, :W // 2] = (220, 30, 30); jp[:, W // 2:] = (30, 30, 220)
Image.fromarray(jp).save(out / 'halves.jpg', quality=95)
print('and halves.jpg')
