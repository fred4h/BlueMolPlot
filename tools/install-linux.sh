#!/usr/bin/env bash
# Build BlueMolPlot from this source tree and install it for the current user (no root needed):
#     tools/install-linux.sh            build and install into ~/.local
#     tools/install-linux.sh --uninstall
# Needs Rust (cargo), Python 3 and the WebKitGTK 4.1 development files:
#   Arch:          sudo pacman -S --needed rust base-devel webkit2gtk-4.1 gtk3 librsvg openssl pkgconf python
#   Debian/Ubuntu: sudo apt install cargo python3 libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libssl-dev pkg-config build-essential
#   Fedora:        sudo dnf install cargo python3 webkit2gtk4.1-devel gtk3-devel librsvg2-devel openssl-devel
# On Arch Linux the package (packaging/arch/PKGBUILD: cd packaging/arch && makepkg -si) is the cleaner way.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
prefix="${PREFIX:-$HOME/.local}"
bin="$prefix/bin/blueplot"
apps="$prefix/share/applications"
icons="$prefix/share/icons/hicolor"
mime="$prefix/share/mime"

refresh() {
  command -v update-mime-database >/dev/null && update-mime-database "$mime" || true
  command -v update-desktop-database >/dev/null && update-desktop-database -q "$apps" || true
  command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$icons" || true
}

if [ "${1:-}" = "--uninstall" ]; then
  rm -f "$bin" "$apps/org.blueplot.BluePlot.desktop" "$mime/packages/org.blueplot.BluePlot.xml"
  for s in 16 24 32 48 64 128 256 512; do rm -f "$icons/${s}x${s}/apps/blueplot.png"; done
  rm -f "$icons/scalable/apps/blueplot.svg"
  refresh
  echo "BlueMolPlot removed from $prefix"
  exit 0
fi

for tool in cargo python3 pkg-config; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool (see the top of this script for the packages to install)" >&2; exit 1; }
done
pkg-config --exists webkit2gtk-4.1 || { echo "Missing: WebKitGTK 4.1 development files (see the top of this script)" >&2; exit 1; }

cd "$here"
python3 tools/build.py
(cd desktop/src-tauri && cargo build --release --locked --features custom-protocol)

install -Dm755 desktop/src-tauri/target/release/blueplot "$bin"
install -Dm644 packaging/linux/org.blueplot.BluePlot.desktop "$apps/org.blueplot.BluePlot.desktop"
sed -i "s|^Exec=blueplot|Exec=$bin|" "$apps/org.blueplot.BluePlot.desktop"
install -Dm644 desktop/src-tauri/linux/org.blueplot.BluePlot.xml "$mime/packages/org.blueplot.BluePlot.xml"
for s in 16 24 32 48 64 128 256 512; do install -Dm644 "native/icons/icon_$s.png" "$icons/${s}x${s}/apps/blueplot.png"; done
install -Dm644 tools/icon.svg "$icons/scalable/apps/blueplot.svg"
refresh
echo
echo "BlueMolPlot installed: $bin (and in your applications menu)."
case ":$PATH:" in *":$prefix/bin:"*) ;; *) echo "Note: $prefix/bin is not in your PATH; start it from the menu or with $bin";; esac
