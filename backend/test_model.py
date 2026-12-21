"""Quick check that nova.gguf loads and answers in both modes.

Run from the nova-app folder:
    conda activate nova
    python backend/test_model.py
"""
import re
import time
from pathlib import Path

from llama_cpp import Llama

MODEL = Path(__file__).resolve().parent.parent / "models" / "nova.gguf"

VOICE = "You are Nova, Anand's personal voice assistant. Reply in 1-3 short spoken sentences."
CHAT = "You are Nova, Anand's personal assistant, in chat mode. Give complete, accurate answers, with code when useful."


def build_prompt(system, user):
    # Qwen3 chat format. Training always had an empty <think></think> block
    # before the answer, so we add it here to stop the model "thinking" out loud.
    return (
        f"<|im_start|>system\n{system}<|im_end|>\n"
        f"<|im_start|>user\n{user}<|im_end|>\n"
        f"<|im_start|>assistant\n<think>\n\n</think>\n\n"
    )


def ask(llm, question, system, max_tokens):
    start = time.time()
    out = llm(build_prompt(system, question), max_tokens=max_tokens,
              temperature=0.7, top_p=0.9, stop=["<|im_end|>", "<|im_start|>"])
    text = re.sub(r"<think>.*?</think>", "", out["choices"][0]["text"], flags=re.S).strip()
    print(f"Q: {question}\nA: {text}\n({time.time() - start:.1f}s)\n---")


if __name__ == "__main__":
    print("Loading", MODEL)
    llm = Llama(model_path=str(MODEL), n_ctx=4096, verbose=False)
    ask(llm, "Hey, who are you?", VOICE, 100)
    ask(llm, "Write a Python function to check if a string is a palindrome", CHAT, 300)
