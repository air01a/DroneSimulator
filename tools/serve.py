"""Serveur de développement local sans cache (les modifications sont prises en compte à chaque rechargement).

Usage : python3 tools/serve.py [port]   (par défaut 8000)
"""
import http.server
import os
import sys
from functools import partial

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), partial(NoCacheHandler, directory=ROOT))
    print(f"http://localhost:{port}")
    server.serve_forever()
