"""Cut the two window pictures out of the hangar panorama.

    python3 tools/backdrop/fit_hangar.py

hangar.jpg was made with image models (Qwen-Image-Edit-2511, then ScaleSR), using
the render of tools/blender/hall_backdrop.py as the template for the perspective.

Through the windows you only see what lies about 15 to 40 degrees below the
horizon. So the panorama is zoomed out and pushed down until planet, ring and
ship sit in there. src/lib/hangarLights.ts places its lights with the same
numbers (SPAN, HEIGHT, TOP), and the views match HALL_VIEWS in hallBackdrop.ts.

Needs Pillow.
"""

from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter

HERE = Path(__file__).parent
OUT = HERE.parent.parent / "public" / "backdrops"

SPAN = 96.64  # degrees the whole panorama fills from left to right
# name: degrees to each side, lowest and highest angle, top edge of the panorama, size
VIEWS = {
    "tall": (28, -52, 0, -8.5, (1456, 1352)),
    "wide": (48, -52, 3, -11, (2208, 1265)),
}
MARGIN = 2600

panorama = Image.open(HERE / "hangar.jpg").convert("RGB")
width, height = panorama.size
per_degree = width / SPAN

# Above and below, the picture fades into the dark instead of ending in an edge.
canvas = Image.new("RGB", (width + 2 * MARGIN, height + 2 * MARGIN), (5, 9, 17))
for strip, y in (((0, 0, width, 10), 0), ((0, height - 10, width, height), MARGIN + height)):
    edge = panorama.crop(strip).filter(ImageFilter.GaussianBlur(6)).resize((width, MARGIN))
    canvas.paste(ImageEnhance.Brightness(edge).enhance(0.5), (MARGIN, y))
canvas.paste(panorama, (MARGIN, MARGIN))

for name, (side, low, high, top, size) in VIEWS.items():
    upper = (top - high) * per_degree
    box = (width / 2 - side * per_degree, upper, width / 2 + side * per_degree, upper + (high - low) * per_degree)
    view = canvas.crop(tuple(round(v + MARGIN) for v in box)).resize(size, Image.LANCZOS)
    view.save(OUT / f"hall-{name}.jpg", quality=86, subsampling=2, progressive=True)
    print(name, size)
