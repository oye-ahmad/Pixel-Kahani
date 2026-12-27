# Pixel-Kahani

**Try it: https://pixel-kahani.vercel.app**

Every pixel has a story. *Kahani* is Urdu for "story".

Pixel-Kahani is an image processing playground that runs in the browser. Snap filters together like blocks, watch a photo change at every step, and click any pixel to see the arithmetic behind its value.

## What you can do

- **Follow a pixel.** Its value appears under every block, along with the sum that produced it.
- **Crack mysteries.** Work out which blocks made each of six finished pictures.
- **Take the code with you.** The page writes matching OpenCV Python for your chain.
- **Use your own photo.** It stays in your browser. Photos over 640 pixels are shrunk to keep things fast.

## Blocks

| Group | Blocks |
| --- | --- |
| Tone | Grayscale, Invert, Brightness, Gamma, Equalise, Posterise |
| Smooth and sharpen | Box blur, Gaussian blur, Median, Sharpen |
| Edges | Sobel, Laplacian, Canny |
| Thresholds | Threshold, Otsu, Adaptive |
| Shapes | Erode, Dilate, Morph combo (opening, closing, gradient, top-hat), Count shapes |
| Mix | Add specks, Mix with photo |

## Run it locally

There is no build step and nothing to install. Open `index.html` in a browser.

## Files

- `index.html` and `style.css`: the page
- `engine.js`: the filters, the pixel explanations and the Python writer
- `app.js`: the interface
- `samples.js`: the sample photos, embedded as data

## Accuracy

The filters were compared with OpenCV 5.1 on three photos. Results match exactly, except for one-level rounding differences in Gaussian averages at some window sizes, which later blocks can amplify. "Add specks" and the colours in "Count shapes" are random, so the Python version differs there.

## Sample photos

From the [scikit-image](https://scikit-image.org) library: Chelsea the cat (Stéfan van der Walt, CC0), coins (Brooklyn Museum, no known copyright restrictions), astronaut Eileen Collins (NASA, public domain), a Falcon 9 launch (SpaceX, public domain) and a scanned page.
