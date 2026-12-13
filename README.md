# Tab Images Downloader

Brave or Chromium based browsers extension for previewing image tabs and downloading selected images individually and in bulk as a zip file.

## Features

- Preview images by hovering mouse over the image thumbnails.
- Select individual images or Select all of them.
- Download one image directly.
- Download multiple images in bulk with a ZIP file.
- Skip unavailable images and report how many were skipped.

## Install in Brave or similar Chromium based browsers 

1. Open `brave://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `Extension` folder.


## Use

1. Open one or more image tabs.
2. Click the Tab Images Downloader icon.
3. Hover over a thumbnail to preview it.
4. Select images, and then click Download button.

Multiple selected images are saved as `images.zip`.

## Files

- `manifest.json` — extension settings and permissions
- `popup.html` — popup layout 
- `popup.js` — selection and download behavior
- `image-source.js` — image loading and previews
- `jszip.min.js` — ZIP file library