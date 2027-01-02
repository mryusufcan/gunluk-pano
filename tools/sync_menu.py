#!/usr/bin/env python3
"""Google E-Tablo'daki aylık yemek menüsünü content.json'a aktarır.

Yalnızca yemek alanlarını günceller; ekip, not, duyuru ve ayarlara dokunmaz.
GitHub Actions içinde çizelge senkronuyla birlikte çalışır."""
import io
import json
import re
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone

import openpyxl

SHEET_ID = "15HdCcOiu9gM_bJm2s4pYXedn0YV43muo9qhAxeBQFSo"
SHEET_URL = f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=xlsx"
CONTENT_PATH = "content.json"

MONTHS = {"ocak": 1, "şubat": 2, "mart": 3, "nisan": 4, "mayıs": 5, "haziran": 6,
          "temmuz": 7, "ağustos": 8, "eylül": 9, "ekim": 10, "kasım": 11, "aralık": 12}
WEEKDAYS = {0: "PAZARTESİ", 1: "SALI", 2: "ÇARŞAMBA", 3: "PERŞEMBE", 4: "CUMA", 5: "CUMARTESİ", 6: "PAZAR"}
WEEKDAY_SET = set(WEEKDAYS.values())
LABEL_RE = re.compile(r"^(personel|hasta)\b")
WINDOW_BACK = 10
WINDOW_FORWARD = 70


def text(value):
    if value is None or isinstance(value, (datetime, date)):
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def tr_lower(value):
    return value.replace("İ", "i").replace("I", "ı").lower()


def cell_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        match = re.search(r"(\d{1,2})[./](\d{1,2})[./](\d{4})", value)
        if match:
            try:
                return date(int(match.group(3)), int(match.group(2)), int(match.group(1)))
            except ValueError:
                return None
    return None


def sheet_month(workbook):
    # Başlık hücrelerinde "OCAK 2027" ara; yoksa sekme adına bak.
    candidates = list(workbook.sheetnames)
    for ws in workbook.worksheets:
        for r in range(1, min(ws.max_row, 5) + 1):
            for c in range(1, ws.max_column + 1):
                candidates.append(text(ws.cell(row=r, column=c).value))
    for value in candidates:
        match = re.search(r"(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+(\d{4})", tr_lower(value))
        if match:
            return int(match.group(2)), MONTHS[match.group(1)]
    return None


def resolve_day(day, sheet_year, sheet_month, weekday_label):
    if day.year == sheet_year and day.month == sheet_month:
        return day
    try:
        fixed = date(sheet_year, sheet_month, day.day)
    except ValueError:
        return None
    # Blok gerçekten başka aya ait olabilir: gün adı orijinal tarihle uyumluysa dokunma.
    if weekday_label and WEEKDAYS[day.weekday()] == weekday_label and WEEKDAYS[fixed.weekday()] != weekday_label:
        return day
    return fixed


def parse_menu(workbook, today):
    month_info = sheet_month(workbook)
    if not month_info:
        return {}
    sheet_year, sheet_month_num = month_info
    # Ay başından itibaren tüm günler alınır; ayın ilk günleri pencere dışında kalmasın.
    window_start = min(today - timedelta(days=WINDOW_BACK), today.replace(day=1))
    window_end = today + timedelta(days=WINDOW_FORWARD)
    collected = {}

    for ws in workbook.worksheets:
        rows = [[ws.cell(row=r, column=c).value for c in range(1, ws.max_column + 1)] for r in range(1, ws.max_row + 1)]
        blocks = []
        for r, row in enumerate(rows):
            dates = {c: cell_date(value) for c, value in enumerate(row) if cell_date(value)}
            if len(dates) >= 2:
                blocks.append((r, dates))
        for index, (start, dates) in enumerate(blocks):
            end = blocks[index + 1][0] if index + 1 < len(blocks) else len(rows)
            labels = {c: text(rows[start + 1][c]).upper() for c in dates} if start + 1 < end else {}
            for column, raw_day in dates.items():
                day = resolve_day(raw_day, sheet_year, sheet_month_num, labels.get(column, ""))
                if not day or not window_start <= day <= window_end:
                    continue
                dishes = []
                for r in range(start + 1, end):
                    cell = text(rows[r][column])
                    if not cell or cell.upper() in WEEKDAY_SET or cell_date(rows[r][column]):
                        continue
                    if LABEL_RE.match(tr_lower(cell)):
                        continue
                    dishes.append(cell)
                if dishes:
                    collected[day.isoformat()] = dishes
    return collected


def fetch_workbook():
    request = urllib.request.Request(SHEET_URL, headers={"User-Agent": "gunluk-pano-menu-sync/1.0"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return openpyxl.load_workbook(io.BytesIO(response.read()), data_only=True)


def main():
    today = date.today()
    with open(CONTENT_PATH, encoding="utf-8") as handle:
        content = json.load(handle)
    menu = parse_menu(fetch_workbook(), today)
    if not menu:
        print("Menü okunamadı: sayfa başlığı ya da tablo düzeni değişmiş olabilir.", file=sys.stderr)
        return 1

    now_ms = int(time.time() * 1000)
    changed = 0
    for day, dishes in sorted(menu.items()):
        entry = content.setdefault("days", {}).setdefault(day, {"team": [], "meal": {"text": "", "updatedAt": 0}})
        meal = entry.setdefault("meal", {"text": "", "updatedAt": 0})
        value = "\n".join(dishes)
        if meal.get("text") != value:
            meal["text"] = value
            meal["updatedAt"] = now_ms
            changed += 1

    if not changed:
        print("Değişiklik yok.")
        return 0

    content["updatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    with open(CONTENT_PATH, "w", encoding="utf-8") as handle:
        json.dump(content, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print(f"{changed} günün menüsü güncellendi.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
