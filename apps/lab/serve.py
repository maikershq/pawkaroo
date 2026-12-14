"""Serve the look lab with caching off, so a phone always loads the latest modules.

    python3 apps/lab/serve.py [--port 8798] [--bind 127.0.0.1]

A phone reaches it over USB with `adb reverse tcp:8798 tcp:8798`.
"""

import argparse
import functools
import http.server
import os


class NoStore(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(prog='serve.py')
    parser.add_argument('--port', type=int, default=8798)
    parser.add_argument('--bind', default='127.0.0.1')
    args = parser.parse_args()
    handler = functools.partial(NoStore, directory=os.path.dirname(os.path.abspath(__file__)))
    with http.server.ThreadingHTTPServer((args.bind, args.port), handler) as server:
        print(f'look lab on http://{args.bind}:{args.port}/', flush=True)
        server.serve_forever()


if __name__ == '__main__':
    main()
