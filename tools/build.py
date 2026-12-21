#!/usr/bin/env python3
"""Build BlueMolPlot: the single self-contained page and the files the desktop app is built from.

    python3 tools/build.py            # writes dist/BlueMolPlot.html and desktop/www/index.html, and the app icons

Needs only Python 3. The PNG icons in native/icons are generated from tools/icon.svg by tools/render_icons.js (Node.js
and Playwright) and kept in the repository, as is desktop/src-tauri/icons/icon.ico (tools/make_ico.py, Pillow).
The desktop app itself is built by the Tauri command line (see desktop/README.md), by tools/install-linux.sh, or
on Arch Linux by packaging/arch/PKGBUILD.
"""
import json
import re
import shutil
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC, DIST, DESKTOP = ROOT / 'src', ROOT / 'dist', ROOT / 'desktop'
ICONS = ROOT / 'native' / 'icons'
VERSION = '0.2.2'


def check_versions():
    """The version is written in several places; they must agree."""
    found = {
        'tools/build.py': VERSION,
        'src/app.js': re.search(r"const VERSION = '([^']+)'", (SRC / 'app.js').read_text(encoding='utf-8')).group(1),
        'desktop/src-tauri/Cargo.toml': re.search(r'^version = "([^"]+)"', (DESKTOP / 'src-tauri' / 'Cargo.toml').read_text(encoding='utf-8'), re.M).group(1),
        'desktop/src-tauri/tauri.conf.json': json.loads((DESKTOP / 'src-tauri' / 'tauri.conf.json').read_text(encoding='utf-8'))['version'],
        'package.json': json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version'],
        'desktop/src-tauri/Cargo.lock': re.search(r'name = "blueplot"\nversion = "([^"]+)"', (DESKTOP / 'src-tauri' / 'Cargo.lock').read_text(encoding='utf-8')).group(1),
        'packaging/arch/PKGBUILD': re.search(r'^pkgver=(\S+)', (ROOT / 'packaging' / 'arch' / 'PKGBUILD').read_text(encoding='utf-8'), re.M).group(1),
    }
    if len(set(found.values())) != 1:
        raise SystemExit('build: the versions differ: ' + ', '.join('%s %s' % kv for kv in found.items()))


def inline_html():
    """Inline every local <link rel="stylesheet" href="x.css"> and <script src="x.js"> of src/index.html."""
    html = (SRC / 'index.html').read_text(encoding='utf-8')

    def css(m):
        return '<style>\n' + (SRC / m.group(1)).read_text(encoding='utf-8') + '\n</style>'
    html, nc = re.subn(r'<link rel="stylesheet" href="([\w./-]+\.css)">', css, html)

    def js(m):
        code = (SRC / m.group(1)).read_text(encoding='utf-8').replace('</script', '<\\/script')
        return '<script>\n' + code + '\n</script>'
    html, n = re.subn(r'<script src="([\w./-]+\.js)"></script>', js, html)
    if n < 20 or nc < 1 or '<script src=' in html or 'rel="stylesheet" href=' in html:
        raise SystemExit('build: inlining failed (%d scripts, %d stylesheets inlined)' % (n, nc))
    print('inlined %d scripts and %d stylesheets' % (n, nc))
    return html


def icns(out):
    """A macOS .icns from the PNG icons."""
    entries = [('icp4', 16), ('icp5', 32), ('icp6', 64), ('ic07', 128), ('ic08', 256), ('ic09', 512), ('ic10', 1024),
               ('ic11', 32), ('ic12', 64), ('ic13', 256), ('ic14', 512)]
    body = b''
    for code, size in entries:
        data = (ICONS / ('icon_%d.png' % size)).read_bytes()
        body += code.encode('ascii') + struct.pack('>I', len(data) + 8) + data
    out.write_bytes(b'icns' + struct.pack('>I', len(body) + 8) + body)


def app_icons():
    dest = DESKTOP / 'src-tauri' / 'icons'
    dest.mkdir(parents=True, exist_ok=True)
    if not (ICONS / 'icon_1024.png').exists():
        print('build: native/icons is empty; run  node tools/render_icons.js native/icons  first', file=sys.stderr)
        return
    for name, size in [('32x32.png', 32), ('64x64.png', 64), ('128x128.png', 128), ('128x128@2x.png', 256), ('icon.png', 512)]:
        shutil.copyfile(ICONS / ('icon_%d.png' % size), dest / name)
    icns(dest / 'icon.icns')
    if not (dest / 'icon.ico').exists():
        print('build: desktop/src-tauri/icons/icon.ico is missing; run  python3 tools/make_ico.py', file=sys.stderr)
    print('app icons in', dest.relative_to(ROOT))


def main():
    check_versions()
    html = inline_html()
    DIST.mkdir(exist_ok=True)
    out = DIST / 'BlueMolPlot.html'
    out.write_text(html, encoding='utf-8')
    print('wrote %s (%.0f kB), version %s' % (out.relative_to(ROOT), out.stat().st_size / 1024, VERSION))
    www = DESKTOP / 'www'
    www.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(out, www / 'index.html')
    print('copied to', (www / 'index.html').relative_to(ROOT))
    app_icons()


if __name__ == '__main__':
    main()
