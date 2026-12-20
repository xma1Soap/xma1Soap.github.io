"""Exercise the real static files in a fresh browser profile. No third-party traffic."""
from __future__ import annotations

import base64
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
import os
from pathlib import Path
import shutil
import tempfile
from threading import Thread
import time
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

# Minimal local fixture. The slow response delays the GIF trailer.
PIXEL = base64.b64decode("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==")
ROOT = Path(__file__).resolve().parents[1]
TEMP = Path(tempfile.gettempdir()).resolve()
errors = []
NOTE_COUNT = len(list((ROOT / "_src" / "posts").glob("*.html")))


def temporary(path):
    value = path.resolve()
    if TEMP not in value.parents:
        raise RuntimeError(f"Browser tests may write only under the temporary directory: {value}")
    return value


@contextmanager
def run_in(scratch):
    # On Windows Chromium may write its diagnostic log relative to the process cwd.
    old = Path.cwd()
    os.chdir(temporary(scratch))
    try:
        yield
    finally:
        os.chdir(old)


@contextmanager
def serve(directory, requests):
    # The test server exposes just the copied public files, never a checkout or user profile.
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            rel = unquote(urlsplit(self.path).path.lstrip("/")) or "index.html"
            if rel == "slow.gif":
                self.send_response(200)
                self.send_header("Content-Type", "image/gif")
                self.end_headers()
                try:
                    self.wfile.write(PIXEL[:-1])
                    comment = bytes([33, 254, 255]) + b"0" * 255 + b"\0"
                    for _ in range(100):
                        self.wfile.write(comment * 16)
                        time.sleep(.05)
                    self.wfile.write(PIXEL[-1:])
                except OSError:
                    pass  # The test cancels the stream after the first frame.
                return
            path = (directory / rel).resolve()
            if directory not in path.parents or not path.is_file():
                self.send_error(404)
                return
            requests.append((rel, self.headers.get("Sec-Purpose", ""), time.time()))
            body = path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(path.name)[0] + "; charset=utf-8")
            self.send_header("Cache-Control", "public, max-age=600")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


def open_page(browser, width=1366, height=768, *, reduced=True, online_images=False, **options):
    context = browser.new_context(
        viewport={"width": width, "height": height}, locale="zh-CN",
        is_mobile=width <= 500, has_touch=width <= 500,
        reduced_motion="reduce" if reduced else "no-preference", **options)
    if not online_images:
        context.route("https://**", lambda route: route.abort())
    page = context.new_page()
    page.set_default_timeout(6000)
    page.on("pageerror", lambda err: errors.append(str(err)))
    return page


def settle(page):
    page.wait_for_load_state("load")
    page.evaluate("() => window.soap.ready")
    page.wait_for_timeout(200)


def search(page, q):
    page.fill("#searchInput", q)
    page.press("#searchInput", "Enter")
    settle(page)
    return page.locator("#grid .card:visible").count()


def layout(browser, root):
    for w, h in [(320, 640), (360, 800), (375, 812), (390, 844), (412, 915),
                 (430, 932), (768, 1024), (1024, 768), (1280, 720), (1366, 768),
                 (1440, 900), (1920, 1080)]:
        p = open_page(browser, w, h)
        p.goto(root)
        size = p.evaluate("""() => {
            const rect = s => document.querySelector(s).getBoundingClientRect();
            return [innerWidth, document.documentElement.scrollWidth,
                Math.round(rect('.toolbar').height), Math.round(rect('.card').top),
                rect('.topnav').left - rect('.brand').right,
                rect('.sort-btn').left - rect('.filters').left];
        }""")
        assert size[0] == size[1] == w and size[4] > 0, (w, size)
        if w <= 460:
            assert size[2] <= 112 and size[5] > 0, (w, size)
        if w >= 1024:
            assert size[3] < h, (w, size)
        if w in (320, 360, 1366):
            for game in ["rim", "sts2", "all"]:
                p.locator(f'[data-filter="{game}"]').click()
                p.wait_for_timeout(40)
                assert p.evaluate("""() => {
                  let a = document.querySelector('.chip.is-on').getBoundingClientRect();
                  let b = document.querySelector('.filter-pill').getBoundingClientRect();
                  return Math.abs(a.x-b.x)<1 && Math.abs(a.width-b.width)<1
                }""")
        p.context.close()
    print("PASS 12 viewport sizes and filter geometry", flush=True)


def search_and_history(browser, root, requests):
    p = open_page(browser)
    requests.clear()
    p.goto(root)
    assert all(part[0] != "assets/archive.js" for part in requests)
    for q, count in [("RimWorld", 1), ("繁体中文", 3), ("亡灵契约师", 9), ("Necrobinder", 9),
                     ("铁甲战士", 12), ("beta更新", 12), ("ＢＥＴＡ 更新", 12), ("蜃景", 2),
                     ("Aeonglass", 8), ("Pillar of Creation", 3), ("0.106.1", 2),
                     ("0.10", 17), ("STS2", 25), ("<zz-test>", 0)]:
        hits = search(p, q)
        assert hits >= count, (q, hits)
        if NOTE_COUNT == 26:
            assert hits == count, (q, hits)
    assert len([r for r in requests if r[0] == "assets/archive.js"]) == 1
    assert p.locator("#empty").is_visible()
    p.click("#emptyReset")
    assert p.locator(".card:visible").count() == NOTE_COUNT
    search(p, "0.100.0")
    assert p.locator(".card:visible").first.get_attribute("data-file") == "patch-0.100.0.html"
    search(p, "Defend")
    assert set(p.locator("#searchHint a").all_text_contents()) == {"守势", "防御"}
    search(p, "蜃景")
    p.locator(".record:visible details summary").first.click()
    extra = p.locator(".more-hit:visible").first
    extra.wait_for()
    href = extra.get_attribute("href")
    extra.click()
    settle(p)
    assert p.url.endswith(href) and "蜃景" in p.locator(":target").inner_text()
    assert p.locator(":target").bounding_box()["y"] > 50
    p.click("a.back")
    settle(p)
    assert p.locator(".record:visible details[open]").count() == 1
    assert p.locator("#searchInput").input_value() == "蜃景"
    p.context.close()
    print("PASS lazy search, terms, original + alias matches and deep links", flush=True)


def return_flow(browser, root, reduced):
    p = open_page(browser, reduced=reduced)
    p.goto(root)
    p.click('[data-filter="sts2"]')
    p.click("#sortBtn")
    expected_count = search(p, "0.10")
    p.wait_for_timeout(700)
    selected = p.locator('[data-file="patch-0.103.0.html"]')
    selected.evaluate("el => el.scrollIntoView({behavior:'instant',block:'center'})")
    p.wait_for_timeout(350)
    before = p.evaluate("scrollY")
    selected.click()
    p.wait_for_url("**/patch-0.103.0.html*")
    settle(p)
    p.click(".back")
    p.wait_for_url("**/index.html*")
    settle(p)
    p.wait_for_timeout(460)
    after = p.evaluate("scrollY")
    assert abs(before-after) < 3, (before, after)
    assert p.locator("#searchInput").input_value() == "0.10"
    assert p.locator(".chip.is-on").get_attribute("data-filter") == "sts2"
    assert p.locator("#sortBtn").get_attribute("data-dir") == "asc"
    assert p.locator(".card:visible").count() == expected_count
    assert p.locator(".card:visible").first.get_attribute("data-ver") == "0.100.0"
    assert p.locator(".card[style*='will-change']").count() == 0
    assert selected.is_visible()
    print("PASS site return", "reduced" if reduced else "animated", before, after, flush=True)
    selected.click()
    p.wait_for_url("**/patch-0.103.0.html*")
    settle(p)
    p.go_back(wait_until="commit")
    p.wait_for_selector("#grid")
    settle(p)
    assert p.locator(".card:visible").count() == expected_count
    assert not p.locator(".vt-layer").count()
    assert abs(before - p.evaluate("scrollY")) < 3
    p.context.close()


def article(browser, root):
    p = open_page(browser, 390, 844)
    p.goto(root + "patch-0.110.0.html")
    p.focus("#railToggle")
    p.keyboard.press("Tab")
    # The first visible control in this article is the on-demand GIF.
    assert p.evaluate("document.activeElement.matches('.gif-toggle')")
    assert p.evaluate("document.activeElement.closest('#railBody') === null")
    p.keyboard.press("Tab")
    p.keyboard.press("Tab")
    assert p.evaluate("document.activeElement.hash") == "#content"
    assert p.get_by_role("link", name="返回补丁列表").count() == 1
    p.click("#railToggle")
    p.wait_for_timeout(180)
    p.evaluate("window.scrollTo({top:document.documentElement.scrollHeight-innerHeight-270,behavior:'instant'})")
    p.wait_for_timeout(160)
    measured, actual = p.evaluate("""() => [
      parseFloat(document.getElementById('readProgress').style.transform.slice(7)),
      scrollY/(document.documentElement.scrollHeight-innerHeight)]""")
    assert abs(measured - actual) < .001, (measured, actual)
    p.click("#toTop")
    p.click("#railToggle")
    assert p.locator("#railBody").get_attribute("inert") is not None
    p.set_viewport_size({"width": 1300, "height": 800})
    p.wait_for_timeout(120)
    assert p.locator("#railBody").get_attribute("inert") is None
    p.goto(root + "patch-0.107.1.html")
    assert p.locator(".pn.next").get_attribute("href").startswith("patch-")
    p.goto(root + "rimworld-1.6.4850.html")
    assert all(href == "index.html#archive" or href.startswith("rimworld-")
               for href in p.locator(".pn").evaluate_all("links => links.map(a => a.getAttribute('href'))"))
    p.context.close()
    print("PASS mobile keyboard, accurate progress, responsive sidebar, same-game adjacency", flush=True)


def theme_and_motion(browser, root):
    p = open_page(browser, 390, 844, color_scheme="light")
    p.add_init_script("""window.draws=0;
      const orig=CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect=function(...args){
        if(this.canvas.id==='glowField')window.draws++;
        return orig.apply(this,args)
      }""")
    p.goto(root)
    p.wait_for_timeout(350)
    idle = p.evaluate("draws")
    p.evaluate("scrollTo(0,2000)")
    p.wait_for_timeout(150)
    p.evaluate("scrollTo(0,0)")
    p.wait_for_timeout(320)
    assert idle == p.evaluate("draws"), (idle, p.evaluate("draws"))
    for page_name in ["", "patch-0.110.0.html"]:
        if page_name:
            p.goto(root + page_name)
        for theme in ("dark", "light"):
            p.emulate_media(color_scheme=theme)
            p.wait_for_timeout(100)
            assert p.evaluate("document.documentElement.dataset.theme") == theme
            assert p.evaluate("localStorage.getItem('soap-theme')") is None
    p.click("#themeBtn")
    p.reload()
    assert p.evaluate("document.documentElement.dataset.theme") == "dark"
    p.click("#themeBtn", modifiers=["Shift"])
    assert p.evaluate("document.documentElement.dataset.theme") == "light"
    p.context.close()
    print("PASS system and manual themes, reduced motion", flush=True)


def glossary_and_gifs(browser, root):
    p = open_page(browser, 360, 800)
    p.goto(root + "glossary.html")
    assert p.locator("tbody tr").count() >= 2036
    p.fill("#glossQuery", "Aeonglass")
    assert p.locator("tbody tr:visible").count() >= 1
    p.get_by_role("link", name="永世沙漏", exact=True).first.click()
    settle(p)
    assert p.locator("#searchInput").input_value() == "永世沙漏"
    assert p.locator(".card:visible").count() >= 8
    gifs = []
    def stub(route):
        gifs.append(route.request.url)
        # One transparent pixel suffices to exercise load/stop; no external files.
        route.fulfill(content_type="image/gif", body=PIXEL)
    p.route("**/*.gif", stub)
    for page_name in ("patch-0.110.0.html", "patch-0.108.0.html", "patch-0.107.1.html"):
        gifs.clear()
        p.goto(root + page_name)
        box = p.locator(".gif")
        box.scroll_into_view_if_needed()
        h = box.bounding_box()["height"]
        assert not gifs
        box.locator("button").click()
        p.locator(".gif.is-playing").wait_for()
        assert len(gifs) == 1 and abs(box.bounding_box()["height"] - h) < 1
        box.locator("button").click()
        assert box.locator("img").count() == 0
    p.context.close()
    print("PASS glossary lookup and on-demand animations", flush=True)


def slow_image(browser, root):
    p = open_page(browser, 390, 844, online_images=True)
    p.goto(root + "patch-0.110.0.html")
    p.locator(".gif-original").evaluate("(a, url) => a.href = url", root + "slow.gif")
    button = p.locator(".gif-toggle")
    button.click()
    p.wait_for_function("""() => {
        const img = document.querySelector('.gif.is-loading img');
        return img && !img.complete && img.naturalWidth === 1;
    }""")
    with p.expect_event("requestfailed", predicate=lambda r: r.url.endswith("/slow.gif")):
        button.click()
    assert p.locator(".gif img").count() == 0
    p.context.close()
    print("PASS progressive loading and cancelling an unfinished transfer", flush=True)


def resilience(browser, root, directory):
    p = open_page(browser)
    p.route("**/assets/archive.js*", lambda route: route.abort())
    p.goto(root)
    assert search(p, "RimWorld") >= 1
    assert p.locator("#retrySearch").is_visible()
    p.unroute("**/assets/archive.js*")
    p.click("#retrySearch")
    settle(p)
    assert search(p, "Necrobinder") >= 9
    p.goto((directory / "index.html").as_uri())
    assert search(p, "Aeonglass") >= 8
    p.context.close()
    p = open_page(browser, java_script_enabled=False)
    p.goto(root)
    assert p.locator(".card:visible").count() == NOTE_COUNT
    p.goto(root + "patch-0.110.0.html")
    assert p.locator(".rail-link:visible").count() == NOTE_COUNT
    p.context.close()
    print("PASS index fallback, retry, local files and JS-disabled reading", flush=True)


def main():
    if TEMP.name.lower() not in {"temp", "tmp"} or TEMP == ROOT or ROOT in TEMP.parents:
        raise RuntimeError("Expected a dedicated system temporary directory")
    requests = []
    with tempfile.TemporaryDirectory(prefix="soap-browser-", dir=TEMP) as scratch:
        folder = temporary(Path(scratch))
        os.environ.update(TMP=str(folder), TEMP=str(folder), TMPDIR=str(folder))
        public = temporary(folder / "public")
        public.mkdir()
        for path in [*ROOT.glob("*.html"), ROOT / "STS2翻译对照表.md"]:
            shutil.copyfile(path, temporary(public / path.name))
        shutil.copytree(ROOT / "assets", temporary(public / "assets"))
        with run_in(folder), serve(public, requests) as root, sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--disable-background-networking"])
            try:
                layout(browser, root)
                search_and_history(browser, root, requests)
                return_flow(browser, root, True)
                return_flow(browser, root, False)
                article(browser, root)
                theme_and_motion(browser, root)
                glossary_and_gifs(browser, root)
                slow_image(browser, root)
                resilience(browser, root, public)
                assert not errors, errors
            finally:
                browser.close()


if __name__ == "__main__":
    main()
