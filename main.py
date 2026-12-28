import base64
import binascii
import json
import logging
import os
import secrets
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated, Literal

import openai
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from persona import PERSONA

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_MODEL = "gpt-6.3-astra"

logger = logging.getLogger("uvicorn.error")
app = FastAPI(title="Retro Chatbot")


def password_matches(header: str, password: str) -> bool:
    """Tarayıcının gönderdiği "Basic base64(kullanıcı:şifre)" başlığını kontrol eder."""
    scheme, _, encoded = header.partition(" ")
    if scheme.lower() != "basic":
        return False
    try:
        credentials = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        return False
    # Kullanıcı adı önemsiz. compare_digest, süre ölçerek şifre tahminini engeller.
    _, _, given = credentials.partition(b":")
    return secrets.compare_digest(given, password.encode())


@app.middleware("http")
async def require_password(request: Request, call_next) -> Response:
    # Her istekte okunur, böylece .env değişince yeniden başlatmak gerekmez.
    load_dotenv(BASE_DIR / ".env", override=True)
    password = os.getenv("APP_PASSWORD")
    if not password:
        # Şifre unutulursa uygulama herkese açık kalmasın: yalnızca bu bilgisayar girebilir.
        # Vekil sunucu arkasında adres X-Forwarded-For ile taklit edilebildiği için,
        # bu başlığı taşıyan istekler yerel sayılmaz.
        is_local = request.client and request.client.host in ("127.0.0.1", "::1")
        if is_local and "x-forwarded-for" not in request.headers:
            return await call_next(request)
        return JSONResponse({"detail": "Dışarıdan erişim için APP_PASSWORD ayarla."}, 403)
    if not password_matches(request.headers.get("Authorization", ""), password):
        return JSONResponse(
            {"detail": "Şifre gerekli."},
            401,
            headers={"WWW-Authenticate": 'Basic realm="Retro Sohbet", charset="UTF-8"'},
        )
    return await call_next(request)


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=20000)


class ChatRequest(BaseModel):
    # Sunucu sohbeti saklamaz, tarayıcı her istekte geçmişi gönderir.
    messages: list[Message] = Field(min_length=1, max_length=40)


async def get_client() -> AsyncIterator[openai.AsyncOpenAI]:
    if not os.getenv("OPENAI_API_KEY"):
        raise HTTPException(503, "OPENAI_API_KEY bulunamadı. .env dosyasına anahtarını ekle.")
    async with openai.AsyncOpenAI() as client:
        yield client


def line(kind: str, text: str = "") -> str:
    """Akıştaki tek bir olay: her satır ayrı bir JSON nesnesi."""
    return json.dumps({"type": kind, "text": text}, ensure_ascii=False) + "\n"


def explain(error: openai.OpenAIError) -> str:
    # Akış başladıktan sonra gelen hatalar düz APIError olur, nedeni yalnızca code'da yazar.
    code = getattr(error, "code", None)
    if code in ("credit_balance_exhausted", "insufficient_quota"):
        return "OpenAI hesabında kredi kalmamış. Hesabına kredi ekleyip tekrar dene."
    if isinstance(error, openai.AuthenticationError):
        return "OpenAI anahtarı geçersiz. .env dosyasını kontrol et."
    if isinstance(error, openai.RateLimitError) or code == "rate_limit_exceeded":
        return "OpenAI dakikalık istek sınırı doldu. Bir dakika bekleyip tekrar dene."
    if isinstance(error, (openai.NotFoundError, openai.PermissionDeniedError)):
        return "Bu modele erişilemiyor. .env içindeki OPENAI_MODEL değerini kontrol et."
    if isinstance(error, openai.APIConnectionError):
        return "OpenAI'ya bağlanılamadı. İnternet bağlantını kontrol et."
    return "OpenAI bir hata döndürdü. Biraz sonra tekrar dene."


async def generate(client: openai.AsyncOpenAI, messages: list[Message]) -> AsyncIterator[str]:
    try:
        stream = await client.responses.create(
            model=os.getenv("OPENAI_MODEL") or DEFAULT_MODEL,
            instructions=PERSONA,
            input=[m.model_dump() for m in messages],
            reasoning={"effort": "low"},
            max_output_tokens=3000,
            store=False,
            stream=True,
        )
        async for event in stream:
            if event.type in ("response.output_text.delta", "response.refusal.delta"):
                yield line("delta", event.delta)
            elif event.type == "response.completed":
                yield line("done")
                return
            elif event.type in ("response.failed", "response.incomplete", "error"):
                logger.error("OpenAI cevabı tamamlanmadı: %s", event.type)
                break
        yield line("error", "Cevap yarıda kesildi. Tekrar dene.")
    except openai.OpenAIError as error:
        logger.error("OpenAI hatası: %s (%s)", type(error).__name__, getattr(error, "code", None))
        yield line("error", explain(error))


@app.post("/api/chat")
async def chat(
    request: ChatRequest,
    client: Annotated[openai.AsyncOpenAI, Depends(get_client)],
) -> StreamingResponse:
    if request.messages[-1].role != "user":
        raise HTTPException(422, "Son mesaj kullanıcıdan gelmeli.")
    return StreamingResponse(
        generate(client, request.messages), media_type="application/x-ndjson"
    )


@app.get("/", include_in_schema=False)
async def index() -> FileResponse:
    return FileResponse(BASE_DIR / "static" / "index.html")


app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8100, reload=True)
