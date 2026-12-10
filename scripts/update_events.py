#!/usr/bin/env python3
"""Build events.json from Teatralno's public event pages.

Only event detail pages linked from the public catalogue roots are considered.
A failed or empty scrape never replaces the last good catalogue.
"""
from __future__ import annotations
import json, re, sys, time
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path
from urllib.parse import urljoin, urlparse
import requests
from bs4 import BeautifulSoup

ROOTS = ("https://teatralno.ru/", "https://play.teatralno.ru/")
ALLOWED_HOSTS = {"teatralno.ru", "www.teatralno.ru", "play.teatralno.ru"}
HEADERS = {"User-Agent": "TeatralnoAfishaBot/1.0"}
MONTHS = {"января":1,"февраля":2,"марта":3,"апреля":4,"мая":5,"июня":6,"июля":7,"августа":8,"сентября":9,"октября":10,"ноября":11,"декабря":12}
SKIP = {"about","contacts","contact","privacy","sert","gift","spect","afisha","projects","search",
        "december","january","february","march","april","may","june","july","august","september","october","november",
        "archangelsk","moscow","saint_petersburg"}

def clean(value):
    return re.sub(r"\s+", " ", (value or "").replace("\xa0", " ")).strip()

def get(url):
    response = requests.get(url, headers=HEADERS, timeout=30)
    response.raise_for_status()
    response.encoding = response.apparent_encoding or "utf-8"
    return BeautifulSoup(response.text, "html.parser")

def meta(soup, *keys):
    for key in keys:
        tag = soup.find("meta", attrs={"property":key}) or soup.find("meta", attrs={"name":key})
        if tag and tag.get("content"):
            return clean(tag["content"])
    return ""

def extract_description(soup):
    """Prefer editorial page sections; use a clean Open Graph description as a fallback."""
    og_description = meta(soup, "og:description", "description")
    if is_editorial_description(og_description):
        return og_description


    # Read only the editorial section body, stopping at the next page section.
    section_names = {"о программе", "о спектакле", "о постановке", "о концерте"}
    stop_names = {
        "творческая группа", "о спектакле в сми", "о концерте в сми",
        "о постановке в сми", "о театре", "галерея", "купить билет",
        "ближайшие события", "другие спектакли", "режиссер", "режиссёр",
    }
    lines = [clean(x) for x in soup.get_text("\n", strip=True).splitlines()]
    lines = [x for x in lines if x]
    candidates = []
    for i, line in enumerate(lines):
        key = line.lower().replace("ё", "е").strip(" #")
        if key not in section_names:
            continue
        parts = []
        for item in lines[i + 1:]:
            normalized = item.lower().replace("ё", "е").strip(" #")
            if normalized in section_names or normalized in stop_names:
                break
            if normalized in {"поделиться", "подробнее", "купить билет"}:
                continue
            if re.search(r"^(?:20-90-26|ип\s|огрнип|инн\s)", item, re.I):
                break
            if item not in parts:
                parts.append(item)
        candidate = clean(" ".join(parts))
        candidate = re.split(
            r"\s+(?:«?Трамплин»?\s*[—-]\s*медиа|Сетевое издание|Автор:|Фото:|www\.)",
            candidate, maxsplit=1, flags=re.I
        )[0]
        if len(candidate) >= 100:
            candidates.append(candidate)
    if not candidates:
        return ""
    candidate = max(candidates, key=len)
    return candidate if is_editorial_description(candidate) else ""


def is_editorial_description(value):
    value = clean(value)
    if len(value) < 100:
        return False
    if re.search(
        r"(?:купить билеты|билеты и расписание|купить билет|афиша на сайте|\||"
        r"отзыв\s+зрителя|хотите\s+оставить\s+отзыв|оставить\s+отзыв)",
        value, re.I
    ):
        return False
    return True

def extract_venue(soup):
    """Extract venue/address lines only; never append following section text."""
    lines = [clean(x) for x in soup.get_text("\n", strip=True).splitlines()]
    lines = [x for x in lines if x]
    venue_names = (
        "Концерт-холл РЦСО", "Областной Дом ветеранов", "Дом ветеранов",
        "ДК Красной Гвардии", "ДК «Рубин»", "Дендросад",
        "Парк", "сквер", "Трамвайное депо", "кафе",
    )
    stop = re.compile(r"^(?:о\s+(?:постановке|спектакле|концерте|театре)|творческая группа|купить билет)$", re.I)
    address = re.compile(r"^(?:ул\.?(?=\s)|улица\b|проспект\b|переулок\b|набережная\b|площадь\b)", re.I)
    for i, line in enumerate(lines):
        if stop.match(line):
            continue
        name = next((v for v in venue_names if line.lower().startswith(v.lower())), None)
        if not name:
            continue
        venue = line[len(name):].strip(" ,—-")
        if not venue:
            venue = name
        if i + 1 < len(lines) and address.match(lines[i + 1]):
            venue = clean(venue + ", " + lines[i + 1])
        # Strip any accidental section heading or text appended to a venue line.
        venue = re.split(r"\s+(?:О постановке|О спектакле|О концерте|О театре|Творческая группа)\b", venue, maxsplit=1, flags=re.I)[0]
        return clean(venue)
    return ""
def discover():
    found = set()
    for root in ROOTS:
        soup = get(root)
        for a in soup.select("a[href]"):
            raw = a.get("href", "").strip()
            if not raw or raw.startswith(("mailto:", "tel:", "javascript:")):
                continue
            url = urljoin(root, raw).split("#")[0].split("?")[0].rstrip("/")
            parsed = urlparse(url)
            if parsed.scheme not in ("http","https") or parsed.netloc.lower() not in ALLOWED_HOSTS:
                continue
            slug = parsed.path.strip("/").split("/")[-1].lower()
            if not slug or slug in SKIP or parsed.path in ("","/"):
                continue
            found.add(url)
    return sorted(found)

def extract_date(text):
    now = datetime.now(ZoneInfo("Asia/Omsk")).replace(tzinfo=None)
    pattern = re.compile(
        r"(?<!\d)(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)"
        r"(?:\s*\([^)]{1,12}\))?(?:\s+[а-яё]{2,3})?(?:\s*,?\s*(?:в\s*)?(\d{1,2}:\d{2}))?", re.I)
    candidates = []
    for match in pattern.finditer(text):
        day, month_name, clock = match.groups()
        hour, minute = map(int, clock.split(":")) if clock else (0,0)
        try:
            dt = datetime(now.year, MONTHS[month_name.lower()], int(day), hour, minute)
            # Roll over only when the omitted-year date is in an earlier month.
            # Past dates within the current month are treated as expired.
            if dt.date() < now.date():
                if dt.month < now.month:
                    dt = dt.replace(year=now.year + 1)
                else:
                    continue
            if dt >= now.replace(hour=0,minute=0,second=0,microsecond=0):
                candidates.append(dt)
        except ValueError:
            pass
    return min(candidates) if candidates else None

def extract_recurring(soup):
    """Return only the recurrence schedule, excluding duration/age/meeting metadata."""
    lines = [clean(x) for x in soup.get_text("\n", strip=True).splitlines()]
    stop = r"(?:Продолжительность|Протяжённость|Число оборотов|Рекомендуемый возраст|Старт от|Точка сбора)"
    for line in lines:
        match = re.match(
            rf"^(Кажд\w+\s+.*?)(?=\s+{stop}\b|$)",
            line, flags=re.I
        )
        if match:
            return clean(match.group(1))[:120]
        match = re.match(r"^(По будням|По выходным)(?:\s+[^.!?]{0,80})?", line, flags=re.I)
        if match:
            return clean(match.group(0))[:120]
    return ""


def extract_event(url):
    soup = get(url)
    h1 = soup.find("h1")
    h1_title = clean(h1.get_text(" ",strip=True) if h1 else "")
    og_title = meta(soup,"og:title","twitter:title")
    # Некоторые шаблоны сайта выводят в H1 название раздела, а не события.
    if not h1_title or re.fullmatch(r"о\s+(?:спектакле|концерте)", h1_title, re.I):
        title = re.sub(r"\s*\(\d+\+\)\s*$", "", og_title).strip() or h1_title
    else:
        title = h1_title
    if not title:
        return None
    description = extract_description(soup)
    image = meta(soup,"og:image","twitter:image")
    if image:
        image = urljoin(url,image)
    text = clean(soup.get_text(" ",strip=True))
    age_match = re.search(r"\b(0|6|12|16|18)\s*\+",text)
    duration_match = re.search(r"(?:(?:продолжительность|длительность)\s*)?(\d{1,2})\s*(?:час(?:а|ов)?|ч)\s*(?:(\d{1,2})\s*мин)?|(\d{1,2})\s*минут",text,re.I)
    clock_duration = re.search(r"(?:продолжительность|длительность)\s*(\d{1,2}):(\d{2})",text,re.I)
    duration = ""
    if clock_duration:
        duration = f"{int(clock_duration.group(1))}:{int(clock_duration.group(2)):02d}"
    if duration_match and not duration:
        if duration_match.group(1):
            duration = f"{int(duration_match.group(1))}:{int(duration_match.group(2) or 0):02d}"
        elif duration_match.group(3):
            duration = f"0:{int(duration_match.group(3)):02d}"
    dt = extract_date(text)
    recurring = extract_recurring(soup)
    host = urlparse(url).netloc.lower()
    is_audio = host == "play.teatralno.ru"
    subtitle = ""
    if h1:
        node = h1.find_next(["h2","h3"])
        if node:
            subtitle = clean(node.get_text(" ",strip=True))
    if subtitle.lower().replace("ё", "е") in {"о спектакле", "о постановке", "о концерте", "о программе"}:
        subtitle = ""
    # Концерт определяем по названию, описанию или заголовку раздела.
    # Не ищем слово во всём тексте: «Концерт-холл» может быть только площадкой спектакля.
    section_headings = " ".join(clean(node.get_text(" ",strip=True))
                                for node in soup.find_all(["h2","h3","h4"]))
    is_concert = bool(
        re.search(r"концерт", title+" "+description+" "+subtitle, re.I)
        or re.search(r"\bо\s+концерте\b", text, re.I)
    )
    if is_audio and recurring:
        kind, start, when_text = "recurring", None, recurring
    elif dt:
        kind, start = "once", dt.strftime("%Y-%m-%dT%H:%M:%S")
        when_text = f"{dt.day} {list(MONTHS)[dt.month-1]} в {dt:%H:%M}"
    elif recurring:
        kind, start, when_text = "recurring", None, recurring
    else:
        return None
    venue = extract_venue(soup)
    # Verified current durations on these audio-performance pages; their embedded
    # metadata has lagged behind the duration shown in the public event catalogue.
    duration_overrides = {
        "https://play.teatralno.ru/vzaimodeystvye": "0:45",
        "https://play.teatralno.ru/ostanovka": "0:55",
    }
    duration = duration_overrides.get(url.rstrip("/"), duration)
    return {"url":url,"title":title,"subtitle":subtitle,"venue":venue,
            "age":age_match.group(0).replace(" ","") if age_match else "",
            "duration":duration,"when_text":when_text,"kind":kind,"start":start,
            "image":image,"description":description,
            "category":"audio" if is_audio else ("concert" if is_concert else "performance")}

MANUAL_FIELDS = {
    "title", "subtitle", "venue", "age", "duration",
    "when_text", "image", "description",
}

def apply_manual_overrides(events, path=Path("manual_overrides.json")):
    """Apply editor-approved fields after scraping so automation cannot overwrite them."""
    if not path.exists():
        return events
    overrides = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(overrides, dict):
        raise ValueError("manual_overrides.json must contain a JSON object keyed by event URL")
    by_url = {event.get("url", "").rstrip("/"): event for event in events}
    for raw_url, fields in overrides.items():
        url = str(raw_url).rstrip("/")
        if url not in by_url:
            print(f"WARNING: manual override URL is not in the current catalogue: {url}", file=sys.stderr)
            continue
        if not isinstance(fields, dict):
            raise ValueError(f"Manual override for {url} must be a JSON object")
        unknown = set(fields) - MANUAL_FIELDS
        if unknown:
            raise ValueError(f"Unsupported manual override fields for {url}: {', '.join(sorted(unknown))}")
        for field, value in fields.items():
            if not isinstance(value, str):
                raise ValueError(f"Manual override {url}.{field} must be a string")
            by_url[url][field] = value.strip()
    return events


def main():
    output = Path("events.json")
    previous = json.loads(output.read_text(encoding="utf-8")) if output.exists() else []
    urls = discover()
    if not urls:
        raise RuntimeError("No event pages discovered; existing events.json was left untouched.")
    events = []
    failed_pages = []
    previous_by_url = {e.get("url", "").rstrip("/"): e for e in previous}
    for url in urls:
        try:
            event = extract_event(url)
            if event:
                # Never erase a previously populated description when a page
                # temporarily omits its editorial block or changes its markup.
                old = previous_by_url.get(url.rstrip("/"))
                if old:
                    # Keep verified catalogue fields whenever page parsing
                    # returns an empty or non-editorial value.
                    old_description = old.get("description", "")
                    if not is_editorial_description(event.get("description", "")) and is_editorial_description(old_description):
                        event["description"] = old_description
                    if not clean(event.get("venue", "")) and clean(old.get("venue", "")):
                        event["venue"] = old["venue"]
                    # Empty or missing scrape results must not erase previously verified fields.
                    for field in ("duration", "image"):
                        if not clean(event.get(field, "")) and clean(old.get(field, "")):
                            event[field] = old[field]
                    old_subtitle = clean(old.get("subtitle", ""))
                    if event.get("subtitle", "").strip().lower() in {"", "точка сбора", "о спектакле", "о постановке", "о концерте", "о программе"} and old_subtitle.lower() not in {"", "точка сбора", "о спектакле", "о постановке", "о концерте", "о программе"}:
                        event["subtitle"] = old_subtitle
                audio_copy = {
                    "https://play.teatralno.ru/vzaimodeystvye": "Аудиоспектакль-свидание для двоих. Вы сидите за одним столиком в кафе, а голоса в наушниках ведут вас через историю о любви и доверии. Рисуйте, пишите, делитесь впечатлениями и попробуйте узнать друг друга заново.",
                    "https://play.teatralno.ru/tancyi": "Спектакль-променад превращает центр Омска в театральную сцену. Вы надеваете наушники, следуете за историей и становитесь её участником — город вокруг постепенно открывается с неожиданной стороны.",
                    "https://play.teatralno.ru/kasatsya": "Саунд-спектакль на колесе обозрения в Омске. Это путешествие длится около получаса — между небом и землёй, когда привычный городской пейзаж становится частью звуковой истории.",
                    "https://play.teatralno.ru/ostanovka": "Иммерсивный спектакль-променад, в котором город становится сценой, а поездка и знакомые остановки — частью истории. Наденьте наушники и отправляйтесь слушать Омск по-новому."
                }
                if event.get("category") == "audio" and not is_editorial_description(event.get("description", "")):
                    event["description"] = audio_copy.get(url.rstrip("/"), "")
                events.append(event)
        except Exception as exc:
            failed_pages.append(url)
            old = previous_by_url.get(url.rstrip("/"))
            if old:
                events.append(old)
                print(f"WARNING: kept previous entry for {url}: {exc}", file=sys.stderr)
            else:
                print(f"WARNING: skipped unavailable new page {url}: {exc}", file=sys.stderr)
        time.sleep(0.2)
    if not events:
        raise RuntimeError("No current event pages parsed; existing events.json was left untouched.")
    unique = {e["url"].rstrip("/"):e for e in events}
    result = sorted(unique.values(),key=lambda e:(e["kind"]!="once",e["start"] or "",e["title"].casefold()))
    result = apply_manual_overrides(result)
    output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"Updated events.json: {len(result)} events; {sum(e['category']=='concert' for e in result)} concerts; {sum(e['category']=='audio' for e in result)} audio performances. Previous catalogue: {len(previous)}.")
    for event in result:
        print(f"EVENT | {event['kind']} | {event['category']} | {event['start'] or event['when_text']} | {event['title']}")
        print(f"FIELDS | {event['title']} | VENUE={event['venue']} | WHEN={event['when_text']} | DESCRIPTION_CHARS={len(event['description'])}")

if __name__ == "__main__":
    main()
