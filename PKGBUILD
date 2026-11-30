pkgname=rsmusic-player
pkgver=0.1.2.1
pkgrel=1
pkgdesc="A desktop music player built with Tauri, React and mpv"
arch=('x86_64')
url="https://github.com/ZAKKTHAI/RSmusic-player"
license=('MIT')
depends=(
  'gtk3'
  'webkit2gtk-4.1'
  'mpv'
  'yt-dlp'
)
makedepends=(
  'git'
  'npm'
  'rust'
)
source=("$pkgname::git+https://github.com/ZAKKTHAI/RSmusic-player.git")
sha256sums=('SKIP')

build() {
  cd "$srcdir/$pkgname"

  npm ci

  npm run tauri -- build --no-bundle
}

package() {
  cd "$srcdir/$pkgname"

  install -Dm755 \
    src-tauri/target/release/tauri-app \
    "$pkgdir/usr/bin/rsmusic-player"

  install -Dm644 \
    src-tauri/icons/icon.png \
    "$pkgdir/usr/share/pixmaps/rsmusic-player.png"

  install -Dm644 /dev/stdin \
    "$pkgdir/usr/share/applications/rsmusic-player.desktop" <<'DESKTOP'
[Desktop Entry]
Name=RS Music Player
Comment=Desktop Music Player
Exec=rsmusic-player
Icon=rsmusic-player
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Player;
DESKTOP
}
