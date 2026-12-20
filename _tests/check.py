"""Read-only checks for generated documents and cross-page navigation."""
from __future__ import annotations

import json
from pathlib import Path
import sys
from urllib.parse import unquote, urlsplit

from bs4 import BeautifulSoup

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "_src"))
import build


def require(ok, message):
    if not ok:
        raise ValueError(message)


def main():
    generated = build.generate()
    for name, data in generated.items():
        require((ROOT / name).read_text(encoding="utf-8") == data, f"Rebuild {name}")
    docs = {name: BeautifulSoup(data, "html.parser")
            for name, data in generated.items() if name.endswith(".html")}
    ids = {name: {tag["id"] for tag in doc.select("[id]")} for name, doc in docs.items()}
    home = docs["index.html"]
    cards = home.select("#grid a.card")
    pages = [c["href"] for c in cards]
    index = json.loads(generated["assets/archive.js"].removeprefix("window.soapArchive = ").rstrip(";\n"))
    require(pages == list(index["pages"]), "Homepage and search index differ")
    require(len(pages) == len(set(pages)) == int(home.select_one("#statCount").text), "Card totals differ")
    for pattern in ("patch-*.html", "rimworld-*.html"):
        require({f.name for f in ROOT.glob(pattern)} <= set(docs), "Check orphaned article pages")
    dates = [a["data-date"] for a in cards]
    require(dates == sorted(dates, reverse=True), "Card order")
    require(home.select_one(".num-date").text == dates[0].replace("-", "."), "Latest date")
    groups = {game: [c["href"] for c in cards if c["data-game"] == game] for game in build.GAMES}
    for chip in home.select("[data-filter]"):
        expected = groups.get(chip["data-filter"], pages)
        require(len(expected) == int(chip.em.text), "Filter count")
    for name, doc in docs.items():
        require(doc.html.get("lang") == "zh-CN" and len(doc.select("h1")) == 1, name)
        require(len(doc.select("[id]")) == len(ids[name]), name + " duplicate id")
        require(doc.select_one('link[rel="canonical"]')["href"] ==
                doc.select_one('meta[property="og:url"]')["content"], name + " canonical")
        for a in doc.select("a[href], link[rel=stylesheet], script[src]"):
            href = a.get("href", a.get("src"))
            target = urlsplit(href)
            if target.scheme == "https":
                continue
            require(not target.scheme and not target.netloc, href)
            path = unquote(target.path) or name
            require(path in generated or (ROOT / path).is_file(), f"{name} missing {path}")
            if target.fragment:
                require(unquote(target.fragment) in ids[path], f"{name} invalid {href}")
        if name not in pages:
            continue
        post = doc.select_one("article#post")
        require(post and len(doc.select("article")) == 1, name + " article wrapper")
        game = post["data-game"]
        group = groups[game]
        require(build.GAMES[game]["name"] in doc.title.text, name + " game title")
        require([a["href"] for a in doc.select(".rail-link")] == sum(groups.values(), []), name + " sidebar")
        require([a["href"] for a in doc.select('.rail-link[aria-current="page"]')] == [name], name)
        i = group.index(name)
        expected = {group[j] for j in (i - 1, i + 1) if 0 <= j < len(group)}
        actual = {a["href"] for a in post.select(".pn")}
        require(actual == (expected or {"index.html#archive"}), name + " adjacent articles")
        anchors = [row[0] for row in index["pages"][name]]
        require(set(anchors) <= ids[name], name + " missing search target")
        require(len(anchors) == len(set(anchors)), name + " repeated search target")
        for img in post.select("img"):
            require(img.get("loading") == "lazy" and img.get("alt"), name + " image")
            require(int(img["width"]) > 0 and int(img["height"]) > 0, name + " size")
            require(not urlsplit(img["src"]).path.lower().endswith(".gif"), name + " eager GIF")
        for box in post.select(".gif"):
            require(box.select_one(".gif-original[href]") and box.select_one(".gif-toggle"), name)
    tables = build.glossary()[1]
    require(sum(len(t["rows"]) for t in tables) == len(docs["glossary.html"].select("tbody tr")), "Glossary rows")
    count = sum(len(items) for items in index["pages"].values())
    print(f"PASS {len(pages)} notes, {count} deep links, {len(index['aliases'])} English lookups")


if __name__ == "__main__":
    main()
