# Nova

A personal, Jarvis-style voice + chat assistant that runs entirely on a local PC. Every model is self-hosted, so there are no cloud AI APIs and no Ollama.

| Part | What it uses |
|---|---|
| Language model | `nova.gguf`: Qwen3-1.7B fine-tuned with LoRA (Google Colab), q8_0, run with llama.cpp |
| Speech to text | Whisper base (faster-whisper, int8 on CPU) |
| Text to speech | Piper, `en_US-lessac-medium` voice |
| Backend | Python, FastAPI + llama-cpp-python |
| Frontend | React + Vite + Tailwind v4, designed in Figma |

## Features
- Chat with streamed replies, code blocks with a copy button, and history saved in the browser
- Voice: click or hold the mic, speak, and Nova answers out loud
- Two modes: **Voice** (1–3 short spoken sentences) and **Chat** (detailed answers with code)
- An animated "voice core" orb that shows Idle / Listening / Transcribing / Thinking / Speaking

## Project layout
```
backend/main.py        FastAPI: /health, /chat (streamed), /transcribe, /speak
backend/test_model.py  Quick check that the GGUF loads and answers
frontend/              React UI (src/App.tsx)
docs/figma-prompt.md   The prompt used to design the UI in Figma
start-nova.bat         Starts the backend and UI, then opens the browser (Windows)
models/                Not in git: nova.gguf, piper/, whisper/
```

## Setup (Windows)
1. **Models:** put `nova.gguf` in `models/`. The Piper voice and Whisper download automatically:
   ```bat
   python -m piper_tts.download_voices en_US-lessac-medium --download-dir models/piper
   ```
   Whisper `base` downloads into `models/whisper` the first time the backend starts.
2. **Python 3.11 environment:**
   ```bat
   conda create -n nova python=3.11 -y
   conda activate nova
   pip install llama-cpp-python --prefer-binary --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu
   pip install fastapi "uvicorn[standard]" piper-tts faster-whisper python-multipart
   ```
3. **Frontend:**
   ```bat
   cd frontend
   npm install
   ```

## Run
Double-click `start-nova.bat`, or start the two parts by hand:
```bat
:: terminal 1
conda activate nova
uvicorn backend.main:app --port 8000

:: terminal 2
cd frontend
npm run dev
```
Then open http://localhost:5174.

## Roadmap
Wake word, speaker verification, RAG over documentation, vision, and a v3 model trained on Qwen3-4B.
