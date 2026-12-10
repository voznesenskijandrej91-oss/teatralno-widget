"""Ручные правки афиши: чтение manual_overrides.json и наложение на события.

Формат файла:
{
  "version": 1,
  "events": {
    "url:https://teatralno.ru/example": {
      "match": {"url": "https://teatralno.ru/example", "title": "Название"},
      "fields": {"description": "Мой текст", "duration": ""}
    }
  }
}

Правила:
- поле есть в "fields"  -> берём значение редактора (даже пустое "");
- поля нет в "fields"   -> остаётся то, что собрал автомат;
- событие не найдено    -> правка остаётся в файле, в лог пишется предупреждение;
- файл повреждён        -> запуск останавливается, events.json не меняется.
"""
from __future__ import annotations
import json
import re
import sys
from pathlib import Path

OVERRIDES_PATH = "manual_overrides.json"
# url и kind менять вручную нельзя: от них зависят ключ события и разделы сайта.
EDITABLE = {"title", "subtitle", "venue", "age", "duration", "when_text",
            "start", "image", "description", "category"}


def _clean(value):
    return re.sub(r"\s+", " ", (value or "").replace("\xa0", " ")).strip()


def _norm_url(value):
    return (value or "").split("#")[0].split("?")[0].rstrip("/")


def load_overrides(path: str = OVERRIDES_PATH) -> dict:
    p = Path(path)
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise RuntimeError(
            f"{path} содержит ошибку (строка {exc.lineno}, символ {exc.colno}): {exc.msg}. "
            "Афиша не обновлена, events.json оставлен без изменений."
        )
    entries = data.get("events") if isinstance(data, dict) else None
    if not isinstance(entries, dict):
        raise RuntimeError(f'{path}: нет раздела "events". Афиша не обновлена.')
    return entries


def apply_overrides(events: list, entries: dict) -> int:
    """Накладывает правки на события (на месте). Возвращает число применённых полей."""
    by_url = {_norm_url(e.get("url")): e for e in events}
    applied = 0
    for key, entry in entries.items():
        if not isinstance(entry, dict) or not isinstance(entry.get("fields"), dict):
            print(f"WARNING: правка {key!r} имеет неверный формат, пропущена.", file=sys.stderr)
            continue
        fields = entry["fields"]
        match = entry.get("match") or {}
        url = _norm_url(match.get("url") or (key[4:] if key.startswith("url:") else ""))
        target = by_url.get(url)
        if target is None:
            # Ссылка могла измениться: ищем по названию, но только если оно одно такое.
            title = _clean(match.get("title", "")).casefold()
            same = [e for e in events if _clean(e.get("title", "")).casefold() == title] if title else []
            if len(same) == 1:
                target = same[0]
                print(f"WARNING: ссылка у {match.get('title')!r} изменилась, правка применена по названию.",
                      file=sys.stderr)
        if target is None:
            print(f"WARNING: событие для правки {key!r} не найдено на сайте, правка сохранена, но не применена.",
                  file=sys.stderr)
            continue
        for field, value in fields.items():
            if field not in EDITABLE:
                print(f"WARNING: поле {field!r} нельзя править вручную, пропущено.", file=sys.stderr)
                continue
            if value is None:
                continue
            target[field] = value if isinstance(value, str) else str(value)
            applied += 1
    return applied
