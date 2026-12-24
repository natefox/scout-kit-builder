#!/usr/bin/env python3
"""Look at the kit builder on your own computer:  python3 serve.py

Always serves the newest files (no browser cache) and takes the next free port if 8000 is busy. Ctrl+C stops it.
"""
import functools, http.server, pathlib, socket, webbrowser


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):        # only what went wrong
            super().log_message(fmt, *args)


def busy(port):
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", port)) == 0


here = str(pathlib.Path(__file__).resolve().parent)
port = next(p for p in range(8000, 8050) if not busy(p))
with http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Handler, directory=here)) as srv:
    print(f"Kit builder: http://localhost:{port}   (Ctrl+C stops it)", flush=True)
    webbrowser.open(f"http://localhost:{port}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print()
