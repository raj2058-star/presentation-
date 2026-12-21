"""Read this computer's hardware and recommend which local models it can run.

Run it with:  python -m jarvis.specs
"""
import platform
import shutil
import subprocess

import psutil

GiB = 1024 ** 3


def _run(cmd: list[str]) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=15).stdout.strip()
    except Exception:
        return ""


def _cpu_name() -> str:
    system = platform.system()
    if system == "Windows":
        name = _run(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_Processor).Name"])
    elif system == "Darwin":
        name = _run(["sysctl", "-n", "machdep.cpu.brand_string"])
    else:
        name = ""
        try:
            for line in open("/proc/cpuinfo"):
                if line.startswith("model name"):
                    name = line.split(":", 1)[1].strip()
                    break
        except OSError:
            pass
    return name or platform.processor() or "unknown"


def _gpus() -> list[dict]:
    gpus = []
    if shutil.which("nvidia-smi"):
        out = _run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
        for line in out.splitlines():
            if "," in line:
                name, mib = line.rsplit(",", 1)
                try:
                    gpus.append({"name": name.strip(), "vram_gb": round(int(mib) / 1024, 1), "nvidia": True})
                except ValueError:
                    pass
    if gpus:
        return gpus
    system = platform.system()
    if system == "Windows":
        out = _run(["powershell", "-NoProfile", "-Command",
                    "Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }"])
        gpus = [{"name": n.strip(), "vram_gb": None, "nvidia": False} for n in out.splitlines() if n.strip()]
    elif system == "Darwin":
        gpus = [{"name": "Apple GPU (shares system RAM)", "vram_gb": None, "nvidia": False}]
    else:
        out = _run(["sh", "-c", "lspci 2>/dev/null | grep -Ei 'vga|3d'"])
        gpus = [{"name": n.split(":", 2)[-1].strip(), "vram_gb": None, "nvidia": False}
                for n in out.splitlines() if n.strip()]
    return gpus


def get_specs() -> dict:
    vm = psutil.virtual_memory()
    disks = []
    for p in psutil.disk_partitions(all=False):
        try:
            u = psutil.disk_usage(p.mountpoint)
            if u.total < GiB:
                continue
            disks.append({"drive": p.mountpoint, "total_gb": round(u.total / GiB), "free_gb": round(u.free / GiB)})
        except (PermissionError, OSError):
            pass
    return {
        "os": f"{platform.system()} {platform.release()} ({platform.version()})",
        "arch": platform.machine(),
        "cpu": _cpu_name(),
        "cores": psutil.cpu_count(logical=False),
        "threads": psutil.cpu_count(logical=True),
        "ram_gb": round(vm.total / GiB, 1),
        "ram_free_gb": round(vm.available / GiB, 1),
        "gpus": _gpus(),
        "disks": disks,
    }


def recommend(s: dict) -> dict:
    vram = max([g["vram_gb"] or 0 for g in s["gpus"] if g.get("nvidia")] or [0])
    apple = platform.system() == "Darwin" and s["arch"] == "arm64"
    budget = s["ram_gb"] * 0.6 if apple else vram
    if budget >= 22:
        llm, note = "qwen3:32b", "Strong local brain."
    elif budget >= 14:
        llm, note = "qwen3:14b", "Good local brain."
    elif budget >= 7:
        llm, note = "qwen3:8b", "Decent local brain; switch to a cloud brain for hard jobs."
    elif budget >= 4:
        llm, note = "qwen3:4b", "Small local brain; use Groq/Gemini free tiers as your main brain."
    else:
        llm = "qwen3:4b" if s["ram_gb"] >= 16 else "qwen3:1.7b"
        note = ("No usable NVIDIA GPU found, so local models run on the CPU (slow). "
                "Set DEFAULT_MODEL=groq or gemini (free tiers) and keep local as an offline backup.")
    if vram >= 6:
        whisper = {"WHISPER_MODEL": "medium", "WHISPER_DEVICE": "cuda", "WHISPER_COMPUTE": "int8_float16"}
    elif s["threads"] and s["threads"] >= 8:
        whisper = {"WHISPER_MODEL": "small", "WHISPER_DEVICE": "cpu", "WHISPER_COMPUTE": "int8"}
    else:
        whisper = {"WHISPER_MODEL": "base", "WHISPER_DEVICE": "cpu", "WHISPER_COMPUTE": "int8"}
    return {"ollama_model": llm, "note": note, "whisper": whisper}


def summary() -> str:
    s = get_specs()
    gpu_lines = ", ".join(
        f"{g['name']}" + (f" ({g['vram_gb']} GB VRAM)" if g["vram_gb"] else "") for g in s["gpus"]
    ) or "none detected"
    disk_lines = ", ".join(f"{d['drive']} {d['free_gb']}/{d['total_gb']} GB free" for d in s["disks"])
    return (
        f"OS: {s['os']} [{s['arch']}]\n"
        f"CPU: {s['cpu']} ({s['cores']} cores / {s['threads']} threads)\n"
        f"RAM: {s['ram_gb']} GB ({s['ram_free_gb']} GB free)\n"
        f"GPU: {gpu_lines}\n"
        f"Disks: {disk_lines}"
    )


if __name__ == "__main__":
    s = get_specs()
    r = recommend(s)
    print("=== Your computer ===")
    print(summary())
    print("\n=== Recommendation ===")
    print(r["note"])
    print(f"\n1) In a terminal run:   ollama pull {r['ollama_model']}")
    print("2) Put these lines in your .env file:")
    print(f"   MODEL_LOCAL=ollama_chat/{r['ollama_model']}")
    for k, v in r["whisper"].items():
        print(f"   {k}={v}")
