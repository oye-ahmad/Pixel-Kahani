# Pixel-Kahani

**Try it: https://pixel-kahani.vercel.app**

Learn image processing one pixel at a time. *Kahani* is Urdu for "story", and every pixel has one.

Pixel-Kahani is a free, interactive course that runs in the browser. Each lesson opens a live photo and a chain of filter blocks. Click any pixel to see the sum behind its value, try the experiments, and take the Python code with you.

## What is inside

- **58 lessons in 11 chapters**, each with the idea, the rule, when to use it, what to watch out for, experiments and a question. Your progress is saved in your browser.
- **8 guided examples**: real projects such as a pencil sketch, a page scanner and a coin counter. A coach gives one small step at a time, checks your work and says what to change.
- **Tiny pictures to paint** in 35 lessons. Paint a 7 × 7 grid and watch the result change number by number.
- **An everyday comparison** in every lesson, so the idea makes sense before the maths.
- **Free play** with 49 blocks to combine as you like. The lesson for the selected block is always on the page.
- **10 mysteries**: work out which blocks made a finished picture.
- **OpenCV Python** for whatever chain you build.
- **Your own photos**, which stay in your browser. Photos over 640 pixels are shrunk to keep things fast.

## Chapters

| Chapter | Topics |
| --- | --- |
| Start here | Pixels, grayscale, histograms, why order matters |
| Light and contrast | Brightness, gamma, log, invert, posterise, stretch, equalise, CLAHE |
| Colour | Colour spaces, channels, saturation, colour masks |
| Noise and smoothing | Convolution, borders, box, Gaussian, two kinds of noise, median, bilateral, motion blur, sharpening, unsharp mask |
| Edges | Gradients, Sobel, Prewitt, Scharr, Laplacian, difference of Gaussians, Canny |
| Segmentation | Threshold, Otsu, adaptive, K-means |
| Shapes | Erode, dilate, opening and closing, filling holes, counting, distance map, skeleton |
| Frequency | Fourier map, low-pass, high-pass |
| Features | Harris corners, Hough lines, local binary patterns, HOG |
| Geometry | Flip, rotate and zoom, pixelate |
| Putting it together | Mixing pictures, building a pipeline, from filters to neural networks |

## Where to start

- **New to the subject:** follow the chapters in order. "What is a pixel?" assumes nothing.
- **Learn best by doing:** open [Examples](https://pixel-kahani.vercel.app/#examples) and start with the pencil sketch.
- **Here for computer vision:** read Convolution, Sobel, Canny, Otsu and Count shapes, then "Building a pipeline".
- **Heading for deep learning:** read Convolution and Edges, then "From filters to neural networks".
- **Only want to experiment:** open [Free play](https://pixel-kahani.vercel.app/#play) and load a recipe.

Every lesson has its own link, such as [pixel-kahani.vercel.app/#lesson-canny](https://pixel-kahani.vercel.app/#lesson-canny), so you can share a single topic.

## Run it locally

There is no build step and nothing to install. Open `index.html` in a browser.

## Files

- `index.html`, `style.css`: the page
- `engine.js`: the core filters, the pixel explanations and the Python writer
- `blocks.js`: the further filters, from colour to features
- `lessons.js`: the chapters and lesson texts. Edit this file to change or add lessons
- `examples.js`: the guided examples, everyday comparisons and tiny pictures
- `app.js`: the interface
- `samples.js`: the sample photos, embedded as data
- `thumbs/`: one preview picture per lesson, named after its id, and one per example, starting with `ex-`

## Add a lesson

1. In `lessons.js`, add an entry to `LESSONS`:

   ```js
   mytopic: { name: 'My topic', photo: 'cat', chain: [['gauss', { k: 9 }], ['canny']], sel: 1,
     idea: 'What it is, in plain words.',
     how: 'the rule in one line', howText: 'What the rule means.',
     use: 'When to reach for it.',
     watch: 'Where it goes wrong.',
     tries: [['Stronger blur', [['gauss', { k: 21 }], ['canny']]]],
     quiz: ['Question?', 'Right answer', 'Wrong answer', 'Another wrong answer', 'Why the first one is right.'] },
   ```

   `photo` is one of `cat`, `astronaut`, `rocket`, `coins` or `page`. `chain` lists block ids with their settings, and `sel` is the block to select first, counting from 0.
2. Add `mytopic` to a chapter in `CHAPTERS` at the top of the same file.
3. In `examples.js`, add `mytopic` to `EVERYDAY` with a one-line comparison. Add it to `TINY` too if a paintable grid would help.
4. Save a 360 × 240 preview as `thumbs/mytopic.jpg`.

## Accuracy

The filters were compared with OpenCV 5.1 on three photos, by running the Python code the page writes. Most match exactly. The known differences:

- Filters built on averages, such as Gaussian, bilateral and CLAHE, can differ by one level from rounding. Later blocks can amplify that.
- Skeleton, HOG, Hough lines and K-means can differ slightly, because the Python version peels, draws or starts in its own way.
- Noise and the colours in Count shapes are random.

## Sample photos

From the [scikit-image](https://scikit-image.org) library: Chelsea the cat (Stéfan van der Walt, CC0), coins (Brooklyn Museum, no known copyright restrictions), astronaut Eileen Collins (NASA, public domain), a Falcon 9 launch (SpaceX, public domain) and a scanned page.
