"""Build the static archive. Run from any directory with Python 3.10+."""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re
import unicodedata

from bs4 import BeautifulSoup
from jinja2 import Environment, FileSystemLoader, StrictUndefined
from markupsafe import Markup

SRC = Path(__file__).resolve().parent
ROOT = SRC.parent
GAMES = {
    "sts2": {"name": "杀戮尖塔2", "en": "Slay the Spire 2", "aliases": "STS2 杀戮尖塔2 Slay the Spire 2"},
    "rim": {"name": "边缘世界", "en": "RimWorld", "aliases": "RimWorld 边缘世界 环世界"},
}
GLOSSARY = "STS2翻译对照表.md"
SITE = "https://xma1soap.github.io/"
TEMPLATES = Environment(
    loader=FileSystemLoader(SRC / "templates"), autoescape=True, undefined=StrictUndefined,
    trim_blocks=True, lstrip_blocks=True, keep_trailing_newline=True,
)


def text(node):
    return " ".join(node.get_text().split())


def normalize(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s).lower().replace("’", "'").replace("‘", "'"))


def glossary():
    """The Markdown glossary is the only source for both spellings and full tables."""
    raw = (ROOT / GLOSSARY).read_text(encoding="utf-8")
    top, *blocks = re.split(r"(?m)^## ", raw)
    notes = [s[2:].replace(chr(96), "") for s in top.splitlines() if s.startswith("> ")]
    tables, translations = [], defaultdict(set)
    for block in blocks:
        lines = block.splitlines()
        label = lines[0].strip()
        grid = [re.split(r"(?<!\\)\|", row.strip()[1:-1]) for row in lines if row.startswith("|")]
        cells = [[c.replace(r"\|", "|").strip() for c in row] for row in grid]
        header, _, *rows = cells
        if any(len(row) != len(header) for row in rows):
            raise ValueError(f"{label} has an incomplete row")
        if "中文" not in header:
            continue  # The totals table is regenerated from the actual rows.
        zh = header.index("中文")
        en = next(i for i, col in enumerate(header) if col.startswith("英文"))
        for row in rows:
            if re.search(r"[\u4e00-\u9fff]", row[zh]) and re.match("[a-zA-Z]", row[en]):
                translations[normalize(row[en])].add(row[zh])
        tables.append(dict(label=label, cols=header, rows=rows, zh=zh, en=en))
    if not tables:
        raise ValueError("Missing glossary tables")
    return notes, tables, translations


def media(fragment):
    """Keep remote images in the author's source, but only load GIFs on demand."""
    for image in fragment.find_all("img"):
        w, h = int(image["width"]), int(image["height"])
        if min(w, h) <= 0 or not image.get("alt"):
            raise ValueError(f"Invalid image dimensions or alt text: {image}")
        image["loading"], image["decoding"] = "lazy", "async"
        if not image["src"].split("?")[0].lower().endswith(".gif"):
            continue
        size = int(image.get("data-bytes", 0))
        body = TEMPLATES.get_template("animation.html").render(
            url=image["src"], label=image["alt"], w=w, h=h,
            size=f"{size / 1_000_000:.2f} MB" if size else "",
        )
        image.replace_with(BeautifulSoup(body.strip(), "html.parser"))


def annotate(fragment, meta):
    """Index paragraphs, not repeated navigation. Use content IDs so earlier insertions keep deep links."""
    toc, blocks, summary = [], [], []
    ids = set()
    for el in fragment.select("[id]"):
        if el["id"] in ids or not re.fullmatch(r"[\w.-]+", el["id"]):
            raise ValueError(f"Invalid or repeated anchor: {el['id']}")
        ids.add(el["id"])

    def anchor(node, value):
        if node.get("id"):
            return node["id"]
        base = "r-" + sha256(value.encode()).hexdigest()[:10]
        key = base
        n = 1
        while key in ids:
            n += 1
            key = f"{base}-{n}"
        ids.add(key)
        node["id"] = key
        return key

    section = sub = ""
    for node in fragment.select("h2, h3, .intro, .note, p, li, figcaption"):
        if node.find_previous("hr") and "数据来源" in text(node):
            continue
        value = text(node)
        if node.name == "li" and node.find("ul"):
            # Nested changes have their own anchors and text.
            value = " ".join("".join(s for s in node.strings if s.find_parent("li") is node).split())
        if not value:
            continue
        target = anchor(node, value)
        if node.name == "h2":
            section = value
            sub = ""
            toc.append((target, value))
        label = " · ".join(part for part in (section, sub if node.name != "h3" else "") if part)
        if node.name == "h3":
            sub = value
        if node.name in {"h2", "h3"}:
            following = node.find_next_sibling()
            if following and following.name == "ul":
                sample = [text(li) for li in following.find_all("li", recursive=False, limit=2)]
                value += "　" + " · ".join(sample)[:105]
        # A change in the body is a better landing spot than its introduction or caption.
        row = [target, label, value]
        if node.name == "li":
            names = [text(t) for t in node.select("strong") if t.find_parent("li") is node]
            if names:
                row.append(names)
        (blocks if section and node.name != "figcaption" else summary).append(row)
    if meta.get("subtitle"):
        summary.append(["post", "概述", meta["subtitle"]])
    return toc, blocks + summary


def read_post(path):
    if not re.fullmatch(r"(?:patch|rimworld)-[a-zA-Z0-9.-]+\.html", path.name):
        raise ValueError(f"Unexpected page name: {path.name}")
    raw = path.read_text(encoding="utf-8")
    header, sep, body = raw.partition("-->")
    if not sep or not header.startswith("<!--"):
        raise ValueError(f"{path.name}: expected JSON metadata in the opening comment")
    meta = json.loads(header[4:])
    for name in ("game", "date", "version", "tag", "title", "summary"):
        if not isinstance(meta.get(name), str) or not meta[name].strip():
            raise ValueError(f"{path.name}: missing {name}")
    if meta["game"] not in GAMES or date.fromisoformat(meta["date"]).isoformat() != meta["date"]:
        raise ValueError(f"{path.name}: invalid game or date")
    meta.update(file=path.name)
    meta.setdefault("heading", f"{meta['version']} {meta['title']}")
    meta.setdefault("keywords", "")
    meta.setdefault("subtitle", "")
    meta.setdefault("byline", "翻译 · 星薄荷")
    meta.setdefault("order", 0)
    meta.setdefault("sortVersion", meta["version"])
    fragment = BeautifulSoup(body.strip(), "html.parser")
    if fragment.select_one("article, nav, script, h1, .toc, .post-nav, html, body"):
        raise ValueError(f"{path.name}: use only the article body in the source")
    toc, blocks = annotate(fragment, meta)
    if not toc:
        raise ValueError(f"{path.name}: expected at least one h2")
    media(fragment)
    for source in fragment.find_all("p"):
        if "数据来源" in text(source):
            source.attrs.pop("style", None)
            source["class"] = ["source"]
    # Insert the TOC between the introduction and the first section.
    if len(toc) > 1:
        toc_html = TEMPLATES.get_template("toc.html").render(items=toc)
        fragment.find("h2").insert_before(BeautifulSoup(toc_html, "html.parser"))
    meta["body"] = Markup(fragment.decode_contents())
    meta["blocks"] = blocks
    return meta


def make_archive(posts, translations):
    corpus = "\n".join(
        "\n".join([p["keywords"], p["summary"], p["heading"], p["title"], *(r[2] for r in p["blocks"])])
        for p in posts if p["game"] == "sts2"
    )
    aliases = {}
    for name, meanings in sorted(translations.items()):
        if len(name) > 2 and any(zh in corpus for zh in meanings):
            aliases[name] = sorted(meanings)
    return {"aliases": aliases, "pages": {p["file"]: p["blocks"] for p in posts}}


def generate():
    posts = [read_post(p) for p in sorted((SRC / "posts").glob("*.html"))]
    posts.sort(key=lambda p: (p["date"], p["order"]), reverse=True)
    groups = {game: [p for p in posts if p["game"] == game] for game in GAMES}
    if not posts:
        raise ValueError("Empty archive")
    notes, tables, translations = glossary()
    archive = make_archive(posts, translations)
    data = json.dumps(archive, ensure_ascii=False, separators=(",", ":"))
    outputs = {"assets/archive.js": "window.soapArchive = " + data + ";\n"}

    def asset(name):
        path = "assets/" + name
        raw = outputs[path].encode() if path in outputs else (ROOT / path).read_text(encoding="utf-8").encode()
        return path + "?v=" + sha256(raw).hexdigest()[:10]

    def render(template, filename, title, description, **extra):
        outputs[filename] = TEMPLATES.get_template(template).render(
            posts=posts, groups=groups, games=GAMES, asset=asset,
            title=title, description=description, canonical=SITE + ("" if filename == "index.html" else filename),
            glossary=GLOSSARY, **extra,
        )

    render("index.html", "index.html", "xma1Soap · 补丁中文存档",
           "按版本、卡牌、角色或英文名查询《杀戮尖塔2》与《边缘世界》的中文补丁与改动历史。")
    render("glossary.html", "glossary.html", "杀戮尖塔2 中英对照表 · xma1Soap",
           "查询《杀戮尖塔2》角色、卡牌、遗物等游戏术语的中英文名称和相关补丁。",
           notes=notes, tables=tables, total=sum(len(t["rows"]) for t in tables))
    for group in groups.values():
        for i, p in enumerate(group):
            name = GAMES[p["game"]]["name"]
            heading = p["heading"] if name in p["heading"] else name + " " + p["heading"]
            render("article.html", p["file"], heading + " · xma1Soap", p["summary"], post=p,
                   newer=group[i-1] if i else None, older=group[i+1] if i+1 < len(group) else None)
    return outputs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Exit 1 for stale output, without writing")
    args = parser.parse_args()
    outputs = generate()
    changed = []
    for name, contents in outputs.items():
        path = ROOT / name
        if path.is_file() and path.read_text(encoding="utf-8") == contents:
            continue
        changed.append(name)
        if not args.check:
            path.write_text(contents, encoding="utf-8", newline="\n")
    if args.check and changed:
        raise SystemExit("Regenerate: " + ", ".join(changed))
    print(f"{len(outputs)} outputs, {len(changed)} changed")


if __name__ == "__main__":
    main()
