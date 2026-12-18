"""vk_widget_sync.py: обновляет виджет афиши в сообществе ВК из events.json.

Это версия vk_widget.py для GitHub Actions: вместо базы afisha.db читает events.json,
ключ сообщества берёт из секрета VK_WIDGET_TOKEN (или из файла vk_widget_token.txt при запуске дома).
Вид плиток тот же, что у старого скрипта.

Картинки плиток: файл vk_tile_images.json в корне репозитория
    {"имя-события-из-адреса": "идентификатор картинки в ВК", "default": "запасная картинка"}
События без картинки в плитки не попадают (как и раньше), скрипт напишет, какие именно.

Запуск:
    python scripts/vk_widget_sync.py --list      # какие события есть и у каких есть картинка
    python scripts/vk_widget_sync.py --dry-run   # показать, что отправится, ничего не отправляя
    python scripts/vk_widget_sync.py             # обновить виджет
"""
import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import requests

EVENTS_PATH = "events.json"
IMAGES_PATH = "vk_tile_images.json"
EVENT_LINKS_PATH = "vk_event_links.json"
TOKEN_PATH = "vk_widget_token.txt"
APP = "https://vk.com/app54872044_-218594573"
MAX_TILES = 10
MAX_LIST_ROWS = 6
MIN_RECURRING = 2
API_URL = "https://api.vk.com/method/"
API_V = "5.131"
ALLOWED_HOSTS = ("vk.com", "vk.ru", "vkontakte.ru", "vkvideo.ru", "assetcache.ru", "vk.me", "vk.cc", "vk.link")
MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня",
          "июля", "августа", "сентября", "октября", "ноября", "декабря"]


def cut(s, n):
    s = (s or "").strip()
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def is_vk_url(url):
    host = (urlparse(url).hostname or "").lower()
    return any(host == h or host.endswith("." + h) for h in ALLOWED_HOSTS)


def load_json(path, default):
    p = Path(path)
    if not p.exists():
        return default
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except ValueError:
        print(f"Файл {path} повреждён, игнорирую.", file=sys.stderr)
        return default


def slug_of(url):
    return re.sub(r"[^A-Za-z0-9_-]", "", urlparse(url).path.strip("/").split("/")[-1])[:60]


def event_link(url, custom):
    if url in custom:
        return custom[url]
    slug = slug_of(url)
    return f"{APP}#{slug}" if slug else APP


def load_events(now=None):
    now = now or dt.datetime.now(ZoneInfo("Asia/Omsk")).replace(tzinfo=None)
    events = load_json(EVENTS_PATH, [])
    if not isinstance(events, list) or not events:
        raise RuntimeError("events.json пуст или не найден, виджет не трогаю.")
    once = sorted(
        (e for e in events if e.get("kind") == "once" and e.get("start")
         and dt.datetime.fromisoformat(e["start"]) >= now),
        key=lambda e: e["start"],
    )
    recurring = [e for e in events if e.get("kind") == "recurring"]
    return once, recurring


def when_label(e):
    if e.get("kind") == "once" and e.get("start"):
        d = dt.datetime.fromisoformat(e["start"])
        label = f"{d.day} {MONTHS[d.month - 1]}"
        if (d.hour, d.minute) != (0, 0):
            label += f", {d:%H:%M}"
        return label
    return e.get("when_text", "")


def pick_events(once, recurring, limit):
    take_rec = min(len(recurring), max(MIN_RECURRING, limit - len(once)))
    take_once = min(len(once), limit - take_rec)
    return once[:take_once] + recurring[:take_rec]


def build_widget(once, recurring, images, custom):
    def icon(e):
        return images.get(slug_of(e["url"])) or images.get("default")

    with_img_once = [e for e in once if icon(e)]
    with_img_rec = [e for e in recurring if icon(e)]
    missing = [e["title"] for e in once + recurring if not icon(e)]

    if with_img_once or with_img_rec:
        tiles = []
        for e in pick_events(with_img_once, with_img_rec, MAX_TILES):
            tiles.append({
                "title": cut(e["title"], 40),
                "descr": cut(when_label(e), 40),
                "url": event_link(e["url"], custom),
                "icon_id": str(icon(e)),
            })
        widget = {"title": "Афиша", "title_url": APP, "tiles": tiles, "more": "Вся афиша", "more_url": APP}
        return "tiles", "return " + json.dumps(widget, ensure_ascii=False) + ";", missing

    rows = []
    for e in pick_events(once, recurring, MAX_LIST_ROWS):
        venue = e.get("venue", "")
        descr = f"{when_label(e)} · {venue}" if venue else when_label(e)
        url = event_link(e["url"], custom)
        rows.append({"title": cut(e["title"], 60), "title_url": url, "descr": cut(descr, 100),
                     "button": "Подробнее", "button_url": url})
    if not rows:
        rows = [{"title": "Афиша скоро обновится", "descr": "Следите за новостями"}]
    widget = {"title": "Афиша", "title_url": APP, "rows": rows, "more": "Вся афиша", "more_url": APP}
    return "list", "return " + json.dumps(widget, ensure_ascii=False) + ";", missing


def get_token():
    token = os.environ.get("VK_WIDGET_TOKEN", "").strip()
    if not token and Path(TOKEN_PATH).exists():
        token = Path(TOKEN_PATH).read_text(encoding="utf-8").strip()
    if not token:
        raise RuntimeError("Нет ключа сообщества: задайте секрет VK_WIDGET_TOKEN или файл vk_widget_token.txt.")
    return token


def update_widget(wtype, code, token):
    r = requests.post(API_URL + "appWidgets.update",
                      data={"type": wtype, "code": code, "access_token": token, "v": API_V}, timeout=30).json()
    if "error" in r:
        raise RuntimeError(f"VK вернул ошибку: {r['error'].get('error_msg')} (код {r['error'].get('error_code')})")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    once, recurring = load_events()
    images = load_json(IMAGES_PATH, {})
    custom = {k: v for k, v in load_json(EVENT_LINKS_PATH, {}).items() if is_vk_url(v)}

    if args.list:
        print("Событие (имя для vk_tile_images.json) | картинка")
        for e in once + recurring:
            slug = slug_of(e["url"])
            print(f"  {slug:<22} {e['title']:<42} {'есть' if (images.get(slug)) else 'НЕТ'}")
        return

    wtype, code, missing = build_widget(once, recurring, images, custom)
    if args.dry_run:
        print(f"Тип виджета: {wtype}\n{code}")
    else:
        update_widget(wtype, code, get_token())
        print(f"Виджет обновлён (тип: {wtype})")
    if missing:
        print(f"\nНет картинки для: {', '.join(missing)}. Эти события в плитках не показаны.")


if __name__ == "__main__":
    try:
        main()
    except Exception as ex:
        print("Ошибка обновления виджета:", ex, file=sys.stderr)
        sys.exit(1)
