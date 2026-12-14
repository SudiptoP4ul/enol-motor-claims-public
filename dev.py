"""
    python dev.py setup    install everything
    python dev.py seed     load data/enol_claims.json into the database
    python dev.py test     run the backend tests
    python dev.py start    start the backend and the frontend
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
VENV = BACKEND / ".venv"
IS_WINDOWS = os.name == "nt"


def venv_python() -> Path:
    return VENV / ("Scripts/python.exe" if IS_WINDOWS else "bin/python")


def npm() -> str:
    found = shutil.which("npm")
    if not found:
        sys.exit("Node.js (npm) was not found. Install Node.js 20.19 or newer from https://nodejs.org")
    return found


def run(command: list, cwd: Path) -> None:
    print(f"\n> {' '.join(str(c) for c in command)}   (in {cwd.name}/)", flush=True)
    code = subprocess.run(command, cwd=cwd).returncode
    if code:
        sys.exit(code)  # the step already printed why; no Python traceback on top


def copy_if_missing(example: Path, target: Path) -> None:
    if not target.exists():
        shutil.copy(example, target)
        print(f"Created {target.relative_to(ROOT)} from the example. Fill in any missing values.")


def setup() -> None:
    if not venv_python().exists():
        run([sys.executable, "-m", "venv", str(VENV)], BACKEND)
    run([venv_python(), "-m", "pip", "install", "--upgrade", "pip"], BACKEND)
    run([venv_python(), "-m", "pip", "install", "-r", "requirements-dev.txt"], BACKEND)
    run([npm(), "ci"], FRONTEND)

    copy_if_missing(BACKEND / ".env.example", BACKEND / ".env")
    copy_if_missing(FRONTEND / ".env.example", FRONTEND / ".env.local")
    print("\nSetup complete. Next: python dev.py seed  (once), then  python dev.py start")


def require_setup() -> None:
    if not venv_python().exists() or not (FRONTEND / "node_modules").exists():
        sys.exit("Please run `python dev.py setup` first.")


def seed() -> None:
    require_setup()
    run([venv_python(), "-m", "scripts.seed"], BACKEND)


def test() -> None:
    require_setup()
    run([venv_python(), "-m", "pytest", "-q"], BACKEND)


def start() -> None:
    require_setup()
    backend = subprocess.Popen(
        [venv_python(), "-m", "uvicorn", "app.main:app", "--reload", "--port", "8000"], cwd=BACKEND
    )
    frontend = subprocess.Popen([npm(), "run", "dev"], cwd=FRONTEND)
    print("\nBackend:  http://localhost:8000/docs\nFrontend: http://localhost:5173\nPress Ctrl+C to stop both.\n")
    try:
        backend.wait()
        frontend.wait()
    except KeyboardInterrupt:
        pass
    finally:
        for process in (backend, frontend):
            if process.poll() is None:
                process.terminate()


COMMANDS = {"setup": setup, "seed": seed, "test": test, "start": start}

if __name__ == "__main__":
    if sys.version_info < (3, 11):
        sys.exit("Python 3.11 or newer is required.")
    if len(sys.argv) != 2 or sys.argv[1] not in COMMANDS:
        sys.exit(__doc__)
    COMMANDS[sys.argv[1]]()