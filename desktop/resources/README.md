# Packaging resources

`icon.png` is the app icon electron-builder turns into each OS's icon format.
It is `public/favicon.svg`, the project's own mark (this repository,
AGPL-3.0-or-later), rendered with ImageMagick:

```sh
magick -background none -density 600 public/favicon.svg -resize 860x860 \
  -gravity center -extent 1024x1024 -depth 8 desktop/resources/icon.png
```
