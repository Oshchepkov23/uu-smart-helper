#!/usr/bin/env python3
"""
Збірка пакетів без Node/Vite:
  dist/uu-smart-helper-chromium.zip  — Chrome, Edge, Brave, Opera
  dist/uu-smart-helper-firefox.xpi   — Firefox (ПК та Android)
Запуск: python build.py
"""
import json
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
DIST = ROOT / "dist"
GECKO_ID = "uu-smart-helper@vitosdray"


def pack(target: Path, manifest: dict, extra: dict | None = None) -> None:
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zf:
        # Фіксована дата файлів — однаковий вміст дає однаковий zip (без зайвих комітів збірки)
        def put(name: str, data: bytes) -> None:
            info = zipfile.ZipInfo(name, date_time=(2024, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, data)
        for f in sorted(SRC.rglob("*")):
            if f.is_file() and f.name != "manifest.json" and not f.name.startswith("."):
                put(f.relative_to(SRC).as_posix(), f.read_bytes())
        for name, path in (extra or {}).items():
            data = path.read_bytes()
            if name.endswith(".ps1") and not data.startswith(b"\xef\xbb\xbf"):
                data = b"\xef\xbb\xbf" + data  # Windows PowerShell 5.1 читає UTF-8 лише з BOM
            put(name, data)
        put("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))
    print(f"✔ {target.relative_to(ROOT)}  ({target.stat().st_size // 1024} KB)")


POLYFILL = ROOT / "node_modules" / "webextension-polyfill" / "dist" / "browser-polyfill.min.js"


def with_polyfill(manifest: dict) -> dict:
    """Якщо встановлено npm-пакет webextension-polyfill — підключаємо його перед shared/api.js."""
    if not POLYFILL.exists():
        return manifest
    shutil.copy(POLYFILL, SRC / "shared" / "browser-polyfill.min.js")
    manifest["content_scripts"][0]["js"].insert(0, "shared/browser-polyfill.min.js")
    print("• підключено webextension-polyfill")
    return manifest


def main() -> None:
    base = with_polyfill(json.loads((SRC / "manifest.json").read_text(encoding="utf-8")))
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()

    chromium = json.loads(json.dumps(base))
    chromium["background"] = {"service_worker": base["background"]["service_worker"]}
    # Windows-оновлювач їде разом із розширенням — так він оновлює й сам себе
    pack(DIST / "uu-smart-helper-chromium.zip", chromium, {"updater/uu-update.ps1": ROOT / "installer" / "uu-update.ps1"})

    firefox = json.loads(json.dumps(base))
    firefox["background"] = {"scripts": base["background"]["scripts"]}
    firefox["browser_specific_settings"] = {
        "gecko": {"id": GECKO_ID, "strict_min_version": "128.0"},
        "gecko_android": {"strict_min_version": "128.0"},
    }
    pack(DIST / "uu-smart-helper-firefox.xpi", firefox)


if __name__ == "__main__":
    main()
