#!/usr/bin/env python3
"""Build events.json from the public Teatralno event catalogues.

The script is deliberately conservative: it keeps the previous catalogue if
sources cannot be read or parsing produces no usable events.
"""
from __future__ import annotations

import json
import re
import sys
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

ROOTS = [
    "https://teatralno.ru/",
    "https://play.teatralno.ru/",
]
HEADERS = {"User-Agent": "TeatralnoAfishaBot/1.0 (+https://github.com/voznesenskijandrej91-oss/teatralno-widget)"}
MONTHS = {
    "января": 1, "февраля": 2, "марта": 3, "апреля": 4,
    "мая": 5, "июня": 6, "июля": 7, "августа": 8,
    "сентября": 9, "октября": 10, "ноября": 11, "декабря": 12,
}
SKIP = {"", "about", "contacts", "contact", "privacy", "sert", "gift", "spect", "afisha", "projects"}

def clean(value: str) -> str:
    return re.sub(r"\\s+", " ", value or "").strip()

def get(url: str) -> BeautifulSoup:
    response = requests.get(url, headers=HEADERS, timeout=25)
    response.raise_for_status()
    response.encoding = response.apparent_encoding or "utf-8"
    return BeautifulSoup(response.text, "html.parser")

def meta(soup: BeautifulSoup, *keys: str) -> str:
    for key in keys:
        tag = soup.find("meta", attrs={"property": key}) or soup.find("meta", attrs={"name": key})
        if tag and tag.get("content"):
            return clean(tag["content"])
    return ""

def discover() -> list[str]:
    found = set()
    for root in ROOTS:
        soup = get(root)
        host = urlparse(root).netloc
        for a in soup.select("a[href]"):
            url = urljoin(root, a.get("href", "")).split("#")[0].split("?")[0].rstrip("/")
            parsed = urlparse(url)
            if parsed.scheme not in ("http", "https") or parsed.netloc not in (host, "teatralno.ru", "www.teatralno.ru", "play.teatralno.ru"):
                continue
            slug = parsed.path.strip("/").split("/")[-1].lower()
            if not slug or slug in SKIP or slug.startswith(("tel:", "mailto:")):
                continue
            if parsed.path in ("", "/"):
                continue
            found.add(url)
    return sorted(found)

def extract_date(text: str):
    now = datetime.now()
    pattern = re.compile(
        r"(?<!\\d)(\\d{1,2})\\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)"
        r"(?:\\s+(?:\\(?[а-я]{2,3}\\)?))?(?:\\s+(?:в\\s*)?(\\d{1,2}:\\d{2}))?",
        re.I,
    )
    candidates = []
    for match in pattern.finditer(text):
        day, month_name, clock = match.groups()
        month = MONTHS[month_name.lower()]
        year = now.year
        hour, minute = (map(int, clock.split(":")) if clock else (0, 0))
        try:
            dt = datetime(year, month, int(day), hour, minute)
            if dt.date() < now.date() - __import__("datetime").timedelta(days=30):
                dt = dt.replace(year=year + 1)
            if dt >= now.replace(hour=0, minute=0, second=0, microsecond=0):
                candidates.append(dt)
        except ValueError:
            continue
    return min(candidates) if candidates else None

def extract_event(url: str):
    soup = get(url)
    title = clean((soup.find("h1").get_text(" ", strip=True) if soup.find("h1") else "") or meta(soup, "og:title", "twitter:title"))
    if not title:
        return None
    description = meta(soup, "og:description", "description")
    image = meta(soup, "og:image", "twitter:image")
    if image:
        image = urljoin(url, image)
    text = clean(soup.get_text(" ", strip=True))
    if not description:
        description = clean((soup.find("meta", attrs={"name": "description"}) or {}).get("content", ""))
    age_match = re.search(r"\\b(0|6|12|16|18)\\s*\\+", text)
    duration_match = re.search(r"(?:продолжительность|длительность)?\\s*(\\d{1,2})\\s*(?:час(?:а|ов)?|ч)\\s*(?:(\\d{1,2})\\s*мин)?|(\\d{1,2})\\s*минут", text, re.I)
    duration = ""
    if duration_match:
        if duration_match.group(1):
            duration = f"{int(duration_match.group(1))}:{int(duration_match.group(2) or 0):02d}"
        elif duration_match.group(3):
            duration = f"0:{int(duration_match.group(3)):02d}"
    dt = extract_date(text)
    recurring = ""
    for sentence in re.findall(r"(?:Кажд\w+|По будням)[^.!?]{0,90}", text, re.I):
        if any(word in sentence.lower() for word in ("день", "выход", "будн", "суб", "воск", "понед", "втор", "сред", "четвер", "пятниц")):
            recurring = clean(sentence)
            break
    is_audio = urlparse(url).netloc.startswith("play.")
    is_concert = bool(re.search(r"концерт|музыкальн", title + " " + description, re.I))
    if dt:
        kind = "once"
        start = dt.strftime("%Y-%m-%dT%H:%M:%S")
        when_text = dt.strftime("%d.%m.%Y %H:%M")
    elif recurring:
        kind, start, when_text = "recurring", None, recurring
    else:
        # Do not publish old/static pages with no current date or recurrence.
        return None
    venue = ""
    for marker in ("Концерт-холл", "Парк", "парк", "Дендросад", "Ротонда", "Трамвай", "сквер", "кафе"):
        pos = text.lower().find(marker.lower())
        if pos >= 0:
            venue = clean(text[pos:pos + 110])
            break
    subtitle = ""
    h1 = soup.find("h1")
    if h1:
        node = h1.find_next(["h2", "h3", "p"])
        if node:
            subtitle = clean(node.get_text(" ", strip=True))
    return {
        "url": url, "title": title, "subtitle": subtitle, "venue": venue,
        "age": age_match.group(0).replace(" ", "") if age_match else "",
        "duration": duration, "when_text": when_text, "kind": kind, "start": start,
        "image": image, "description": description,
        "category": "audio" if is_audio else ("concert" if is_concert else "performance"),
    }

def main():
    output = Path("events.json")
    old = json.loads(output.read_text(encoding="utf-8")) if output.exists() else []
    urls = discover()
    if not urls:
        raise RuntimeError("No event pages discovered; keeping the existing catalogue.")
    events = []
    for url in urls:
        try:
            event = extract_event(url)
            if event:
                events.append(event)
            time.sleep(0.25)
        except Exception as exc:
            print(f"Skip {url}: {exc}", file=sys.stderr)
    # A failed/partial scrape must never replace a populated catalogue with an empty one.
    if not events:
        raise RuntimeError("No usable events parsed; keeping the existing catalogue.")
    # De-duplicate by canonical URL, preserving all event types (performances and concerts).
    unique = {e["url"].rstrip("/"): e for e in events}
    result = sorted(unique.values(), key=lambda e: (e["kind"] != "once", e["start"] or "", e["title"].casefold()))
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\\n", encoding="utf-8")
    print(f"Updated {output}: {len(result)} events ({sum(e['category']=='concert' for e in result)} concerts, {sum(e['category']=='audio' for e in result)} audio works). Previous: {len(old)}.")

if __name__ == "__main__":
    main()
