# Blooming Oracle

A classroom-scale p5.js and ml5.js HandPose prototype. The body is both the seed and the gardener: slow hand movements grow a flower, and calm hands are rewarded.

## Run

The webcam will not work by double-clicking `index.html`. Start a local server from this folder:

```bash
python3 -m http.server 8000
```

If `python3` asks to install the command line developer tools, use the Ruby that ships with macOS instead:

```bash
ruby -run -e httpd . -p 8000
```

Then open `http://localhost:8000` in Chrome and allow camera access.

**Before visitors arrive, press `N` once.** Browsers only allow sound after a key press or click, so this turns the sound on. After that, the whole piece runs with hands only.

## Interaction

The camera fills the background of Select, Bloom and Shape as a blurred, softly tinted mirror with a fine layer of tiny pixel flowers on top, like patterned frosted glass. Visitors see themselves move, but not a sharp, realistic image of their face (`MIRROR_BLUR` sets the blur, `PIXEL_FLOWER_GAP` the flower spacing). Moving fingertips leave a trail of pollen and tiny flowers on every screen.

Select, Bloom and Shape each open with a gesture card that shows the move as an animated pair of hands. The card stays until the visitor rests a fingertip on **I'm ready** for about a second (or clicks), so they decide when to start.

- **Welcome:** raise both hands to the camera to begin. A small camera preview shows whether both hands are found. If the camera is blocked or doesn't start, a help panel explains how to fix it.
- **Select:** move both hands left and right to point at one of five flower species (a pointer under the flowers follows the hands), then keep still for 2 seconds.
- **Bloom:** a seed sprouts into a stem and bud between the visitor's hands. Pulling the hands apart opens the petals one by one, with a rising note for each step. Holding them wide for 2 seconds finishes the bloom.
- **Shape:** the flower stays between the hands.
  - move both hands left or right to pick one of 8 colors (warm on the left, cool on the right), using only the middle of the camera so every color is easy to reach
  - tilt the line between the hands to bend the stem
  - move the hands wider or closer to change the size
  - curl the fingers for thin, pointed petals; open them for wide, round petals
  - **stay calm:** petals drift in the air. Slow, steady hands draw them to the flower, where each one settles and makes the pattern richer (more petals, dots, florets or layers, depending on the species). Fast movement scatters them. After 4 seconds of shaping, staying calm for 4 seconds finishes the flower.
- **Oracle:** the flower's name, meaning and message appear. The stem's direction picks the message: leaning left, upright, or leaning right.
- **Keep:** the postcard appears for 15 seconds with a QR code. Scanning it opens the same postcard on the visitor's phone (`postcard.html`), where they press and hold the picture to save it. Its stamp shows the flower number (No. 001, No. 002…), counted across all visitors and saved in the browser.

Every flower also gets its own stem curve and one to three leaves from its random seed, so two visitors with the same gestures still grow different flowers.
- **Garden:** the flower grows into the collective garden while little visitors stroll along the grass, then the piece returns to Welcome for the next visitor.

If the camera loses both hands for 8 seconds during Select, Bloom or Shape, the piece resets to Welcome.

## Postcard QR code

The QR code holds the whole postcard in its link (flower type, color, petal shape, bend, size, pattern, seed, number, message and date). `postcard.html` redraws the postcard from that link, so nothing is uploaded or stored on a server.

Phones can't open a `localhost` address. When the piece runs on `localhost`, the Keep screen shows a small pink host note, and the QR code needs a real address set in `POSTCARD_BASE_URL` near the top of the postcard section of `sketch.js`:

- **Same Wi-Fi:** use this computer's local address, for example `"http://192.168.4.25:8000/postcard.html"` (find it with `ipconfig getifaddr en0`; it changes on a different network). The server must be running, and the phone on the same Wi-Fi. Some school and public networks block phones from reaching other computers; then use the next option.
- **Online:** put the project on GitHub Pages (or any https host). When the piece itself is opened from an https address, the QR code points to that same site automatically and `POSTCARD_BASE_URL` is ignored.

## Tuning after playtesting

- All timings are in `TIMING` at the top of `sketch.js`.
- How easily hands count as "calm" is set by `CALM_DEADZONE` and `CALM_RANGE`. If real hand tracking jitters too much for calm ever to reach the top, raise `CALM_DEADZONE`.
- How far apart the hands must be to fully open the petals is set in `getHandControl` (`map(handDistance, 60, 380, 0, 1)`).
- If petal shape barely changes when people curl and open their fingers, adjust the fist / open-hand range in `fingerOpenness` (`map(reach / tips.length, 1.15, 1.85, 0, 1, true)`).

## Backup controls

- `N`: turn sound on (first press) or toggle it.
- `M`: toggle mouse mode. In mouse mode the automatic timers are off and each screen advances on click.
- In mouse mode, hover and click to choose a flower, and move up and down to open the flower.
- On the shaping screen in mouse mode, move left and right to change its colors and up and down to bend it. Slow mouse movement draws petals in. Click when finished.
- `S`: save the postcard as a PNG on the Oracle or Keep screen.
- `Space`: dismiss a gesture card, or move to the next screen during testing.
- `R`: restart. Without a working camera, `R` reloads the page to ask for the camera again.
- `C`: clear the saved garden and restart the flower numbers at 001.

## Files

- `index.html`: loads p5.js, ml5.js, the QR code library, fonts, and the sketch.
- `postcard.html`: the phone page a visitor reaches by scanning the QR code; it reuses `sketch.js` to draw their postcard.
- `sketch.js`: contains the interaction, flower drawing, sound, postcard, and garden code.
