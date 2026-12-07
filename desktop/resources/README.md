# Packaging resources

`mark.svg` is the app's mark, the K, drawn to the edges of its canvas: the source of every icon
below. `public/favicon.png` is it at 1080 pixels, and two app icons are made from that with
ImageMagick; electron-builder turns each into its OS's icon format:

- `icon.png`, for Windows and Linux: the K with a little padding. Those systems show an app icon
  with nothing behind it.
- `icon-mac.png`, for macOS: the K at Apple's size, 824 of 1024 pixels. macOS sets an icon that has
  no rounded square of its own on one, and at that size the K sits like the icons beside it.

```sh
magick -background none -density 288 desktop/resources/mark.svg -resize 1080x1080 -depth 8 public/favicon.png
magick public/favicon.png -resize 900x900 -gravity center -background none \
  -extent 1024x1024 -depth 8 desktop/resources/icon.png
magick public/favicon.png -resize 824x824 -gravity center -background none \
  -extent 1024x1024 -depth 8 desktop/resources/icon-mac.png
```

`appx/` holds the tile images of the Microsoft Store package (electron-builder's
`appx` target reads every file in it), made from `icon.png`:

```sh
cd desktop/resources
magick icon.png -resize 50x50 -depth 8 appx/StoreLogo.png
magick icon.png -resize 150x150 -depth 8 appx/Square150x150Logo.png
magick icon.png -resize 44x44 -depth 8 appx/Square44x44Logo.png
magick icon.png -resize 150x150 -gravity center -background none -extent 310x150 -depth 8 appx/Wide310x150Logo.png
# The taskbar and Start list icon, drawn without a tile behind it:
for s in 16 24 32 48 256; do magick icon.png -resize ${s}x${s} -depth 8 appx/Square44x44Logo.targetsize-${s}_altform-unplated.png; done
```
