"""Capture only bundled demos and two signed-out public landing pages."""
import io
import os
from urllib.parse import urlsplit
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets/project-shots"
PUBLIC = {
    "eternaldoom": ("https://eternal-doom-game.web.app/", "Even gods"),
    "codecollab": ("https://codecollab-rudra.web.app/", "Build Faster"),
}
LOCAL = "soundify insighthub gamepro pulsechat cartforge quizops taskflow studenthub expenseflow".split()


def capture(browser, key, url, marker):
    page = browser.new_page(viewport={"width": 1280, "height": 720}, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda error: errors.append(error.name))
    if key in LOCAL:
        directory = (ROOT / "projects" / key).resolve()

        def serve(route):
            path = (ROOT / urlsplit(route.request.url).path.lstrip("/")).resolve()
            if path.is_relative_to(directory) and path.is_file():
                route.fulfill(path=path)
            else:
                route.abort()

        page.route("https://preview.invalid/**", serve)
    response = page.goto(url, wait_until="domcontentloaded")
    if not response.ok or page.url.split("/")[2] != url.split("/")[2]:
        raise RuntimeError(key)
    if marker:
        page.get_by_text(marker, exact=False).first.wait_for(timeout=8500)
    else:
        page.wait_for_function("document.body.innerText.trim().length > 50")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(1500)
    frame = Image.open(io.BytesIO(page.screenshot(animations="disabled")))
    if errors or frame.convert("L").entropy() < 1:
        raise RuntimeError(f"Invalid preview for {key}")
    frame.save(OUT / (key + ".webp"), quality=91, method=6)
    print(key, response.status, flush=True)
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome" if os.getenv("GITHUB_ACTIONS") else None)
        if os.getenv("GITHUB_EVENT_NAME") != "schedule":
            for key in LOCAL:
                capture(browser, key, f"https://preview.invalid/projects/{key}/index.html", "")
        for key, (url, marker) in PUBLIC.items():
            capture(browser, key, url, marker)
        browser.close()
