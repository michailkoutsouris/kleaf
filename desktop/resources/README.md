# Packaging resources

`icon.png` is the app icon electron-builder turns into each OS's icon format.
It is `public/favicon.png`, padded and resized with ImageMagick:

```sh
magick public/favicon.png -resize 860x860 -gravity center -background none \
  -extent 1024x1024 -depth 8 desktop/resources/icon.png
```
