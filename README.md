# Retro Chatbot

Sorulara 1997 Türkiye'sinde yaşıyormuş gibi cevap veren, eğitim amaçlı bir chatbot.
Python, FastAPI, OpenAI Responses API ve düz HTML/CSS/JavaScript kullanır.

## Kurulum

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.example .env
```

`.env` dosyasını aç ve `OPENAI_API_KEY` değerini gir. Uygulamayı başka cihazlardan
açacaksan veya internette yayınlayacaksan uzun bir `APP_PASSWORD` da belirle. Tarayıcı
sorduğunda kullanıcı adına istediğini yazabilirsin, yalnızca şifre kontrol edilir.

## Çalıştırma

```bash
.venv/bin/python main.py
```

Sonra http://127.0.0.1:8000 adresini aç.

## Dosyalar

- `main.py`: FastAPI sunucusu ve OpenAI isteği
- `persona.py`: botun karakteri
- `static/`: sohbet arayüzü
- `tests/`: OpenAI'ya istek atmayan testler

## Test

```bash
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pytest
```
