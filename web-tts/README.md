# Рушій голосу Piper для браузера (iPad / телефон)

Ці файли використовує скрипт `uu-smart-helper.user.js`, щоб читати лекції голосом
**Тетяни** (`uk_UA-tetiana-high`) прямо на пристрої, без сервера й без застосунків.
Перед запуском кожен файл перевіряється за SHA-256 (відбитки вшиті в скрипт).

| Файл | Звідки | Ліцензія |
|---|---|---|
| `ort.wasm.min.js`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm` | [onnxruntime-web](https://github.com/microsoft/onnxruntime) 1.23.0 | MIT |
| `piper_phonemize.js`, `.wasm`, `.data` | [diffusionstudio/piper-wasm](https://github.com/diffusionstudio/piper-wasm) 1.0.0 (piper-phonemize + eSpeak-ng) | MIT; дані eSpeak-ng — GPL-3.0 |

Модель голосу завантажується з [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices)
(`uk/uk_UA/tetiana/high`) і перевіряється за SHA-256 `1206d844…c85c`.
