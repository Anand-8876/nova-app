"""Nova backend: FastAPI + llama.cpp running nova.gguf locally.

Run from the nova-app folder:
    conda activate nova
    uvicorn backend.main:app --port 8000

Endpoints:
    GET  /health -> {"status": "ok", "model": "nova.gguf"}
    POST /chat   -> {"messages": [{"role": "user", "content": "..."}], "mode": "chat" | "voice"}
                    Streams the reply back as plain text, piece by piece.
    POST /speak  -> {"text": "..."}  Returns the text spoken by Piper as a WAV file.
    POST /transcribe -> multipart form with an "audio" file. Returns {"text": "..."} from Whisper.
"""
import io
import re
import threading
import wave
from pathlib import Path
from typing import List, Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import Response, StreamingResponse
from faster_whisper import WhisperModel
from llama_cpp import Llama
from piper_tts import PiperVoice
from pydantic import BaseModel

MODELS = Path(__file__).resolve().parent.parent / "models"
MODEL_PATH = MODELS / "nova.gguf"
VOICE_PATH = MODELS / "piper" / "en_US-lessac-medium.onnx"

SYSTEM = {
    "voice": "You are Nova, Anand's personal voice assistant. Reply in 1-3 short spoken sentences.",
    "chat": "You are Nova, Anand's personal assistant, in chat mode. Give complete, accurate answers, with code when useful.",
}
MAX_TOKENS = {"voice": 150, "chat": 1024}
MAX_HISTORY = 12  # last N messages sent to the model, so the prompt fits in n_ctx

print(f"Loading {MODEL_PATH} ...")
llm = Llama(model_path=str(MODEL_PATH), n_ctx=4096, verbose=False)
lock = threading.Lock()  # llama.cpp handles one generation at a time
print(f"Loading voice {VOICE_PATH.name} ...")
voice = PiperVoice.load(str(VOICE_PATH))
voice_lock = threading.Lock()
print("Loading Whisper (base) ...")
whisper = WhisperModel("base", device="cpu", compute_type="int8", download_root=str(MODELS / "whisper"))
whisper_lock = threading.Lock()
print("Nova is ready.")

app = FastAPI(title="Nova")


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    messages: List[Message]
    mode: Literal["chat", "voice"] = "chat"


def build_prompt(system: str, messages: List[Message]) -> str:
    # Qwen3 chat format. Training put an empty <think></think> block before every
    # answer, so we add it too; that keeps the model from "thinking" out loud.
    parts = [f"<|im_start|>system\n{system}<|im_end|>\n"]
    for m in messages:
        parts.append(f"<|im_start|>{m.role}\n{m.content}<|im_end|>\n")
    parts.append("<|im_start|>assistant\n<think>\n\n</think>\n\n")
    return "".join(parts)


def clean(text: str) -> str:
    """Remove any <think>...</think> text, including an unfinished one at the end."""
    while "<think>" in text:
        start = text.index("<think>")
        end = text.find("</think>", start)
        if end == -1:
            return text[:start]
        text = text[:start] + text[end + len("</think>"):]
    # Hold back a partial "<think" at the very end until we know what it is.
    for i in range(1, len("<think>")):
        if text.endswith("<think>"[:i]):
            return text[:-i]
    return text


def generate(req: ChatRequest):
    prompt = build_prompt(SYSTEM[req.mode], req.messages[-MAX_HISTORY:])
    with lock:
        raw, sent = "", 0
        for chunk in llm(prompt, max_tokens=MAX_TOKENS[req.mode], temperature=0.7, top_p=0.9,
                         stop=["<|im_end|>", "<|im_start|>"], stream=True):
            raw += chunk["choices"][0]["text"]
            visible = clean(raw).lstrip()
            if len(visible) > sent:
                yield visible[sent:]
                sent = len(visible)


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_PATH.name}


@app.post("/chat")
def chat(req: ChatRequest):
    if not req.messages or req.messages[-1].role != "user":
        raise HTTPException(400, "The last message must be from the user.")
    return StreamingResponse(generate(req), media_type="text/plain; charset=utf-8")


class SpeakRequest(BaseModel):
    text: str


def speakable(text: str) -> str:
    """Turn a reply into something worth reading aloud: no code blocks or markdown symbols."""
    text = re.sub(r"```.*?(```|$)", " (code shown on screen) ", text, flags=re.S)
    text = re.sub(r"[`*#>_]", "", text)
    return re.sub(r"\s+", " ", text).strip()[:1500]


@app.post("/speak")
def speak(req: SpeakRequest):
    text = speakable(req.text)
    if not text:
        raise HTTPException(400, "Nothing to say.")
    buf = io.BytesIO()
    with voice_lock, wave.open(buf, "wb") as wav:
        voice.synthesize_wav(text, wav)
    return Response(buf.getvalue(), media_type="audio/wav")


@app.post("/transcribe")
def transcribe(audio: UploadFile = File(...)):
    data = audio.file.read()
    if not data:
        raise HTTPException(400, "Empty recording.")
    with whisper_lock:
        # initial_prompt nudges Whisper to spell the names correctly.
        segments, _ = whisper.transcribe(io.BytesIO(data), language="en", vad_filter=True,
                                         initial_prompt="Anand talking to Nova, his assistant.")
        text = " ".join(s.text.strip() for s in segments).strip()
    return {"text": text}
