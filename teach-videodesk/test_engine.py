import base64
import json
import os
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from unittest.mock import patch

import engine


class SpeechTest(unittest.TestCase):
    def test_transcribe(self):
        received = []

        class Local(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                received.append((self.path, self.rfile.read(int(self.headers["Content-Length"]))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({"segments": [
                    {"start": -1, "end": 0.6, "text": "第一句"},
                    {"start": 0.55, "end": 3, "text": "第二句"}]}).encode())

        with HTTPServer(("127.0.0.1", 0), Local) as server:
            server.timeout = 5
            thread = Thread(target=server.handle_request)
            thread.start()
            with patch.dict(os.environ, DESK_ASR_PORT=str(server.server_port), DESK_ASR_MODEL="demo"):
                result = engine.run({"pcm": base64.b64encode(bytes(32000)).decode()}, "cpu")
            thread.join()
        self.assertEqual(received[0][0], "/v1/audio/transcriptions")
        self.assertIn(b"RIFF", received[0][1])
        self.assertIn(b"verbose_json", received[0][1])
        self.assertEqual(result["entries"], [
            dict(start=0, end=.6, lines=["第一句"]), dict(start=.6, end=1, lines=["第二句"])])

    def test_bounds_and_opt_in(self):
        with patch.dict(os.environ, DESK_ASR_PORT=""):
            for p in [{"pcm": "!!!"}, {"pcm": ""}, {"pcm": "x"*1280001},
                      {"pcm": base64.b64encode(bytes(16000)).decode()}, {"url": "file"}]:
                with self.assertRaises(ValueError):
                    engine.run(p, "cpu")
        with self.assertRaises(ValueError):
            engine._captions({"text": " "}, 1)
        self.assertEqual(len(engine._captions({"text": "图"*128}, 3)), 2)
