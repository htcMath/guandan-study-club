"""Local engine for the standalone Mac build. Started by v2/ai.js."""
import multiprocessing
import sys
import threading
from pathlib import Path

def main():
    import server

    # Keep the shareable application read-only. Nothing from the developer's
    # archive is needed, even when launched beside an existing source checkout.
    server.ARCHIVE = Path.home() / "Library" / "Application Support" / "GuandanStudyClub" / "records"
    server.ARCHIVE.mkdir(parents=True, exist_ok=True)
    http = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)

    def parent_watch():
        # EOF also covers Force Quit or a closed terminal during testing.
        while sys.stdin.buffer.read(1):
            pass
        http.shutdown()

    def warm_model():
        # The first torch import may take several seconds on a new Mac.
        # Load during the opening screen without blocking the local web UI.
        with server.MODEL_LOCK:
            from model.adapter import load_model
            load_model()

    threading.Thread(target=parent_watch, daemon=True).start()
    warmup = threading.Thread(target=warm_model, name="DanKS preload")
    warmup.start()
    with http:
        print(f"http://127.0.0.1:{http.server_port}/", flush=True)
        http.serve_forever(poll_interval=.2)
    # Keep Python alive until imports have registered their shutdown hooks.
    warmup.join()

if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
