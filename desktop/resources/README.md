# Packaging resources

`icon.png` is the app icon electron-builder turns into each OS's icon format.
It is `public/favicon.png`, padded and resized with ImageMagick:

```sh
magick public/favicon.png -resize 860x860 -gravity center -background none \
  -extent 1024x1024 -depth 8 desktop/resources/icon.png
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
