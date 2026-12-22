import base64
import binascii
import io
import json
import queue
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from PIL import Image, ImageOps
from paddleocr import PaddleOCR

MAX_IMAGE_BYTES = 5 * 1024 * 1024
DATA_URL_RE = re.compile(r"^data:image/(?:jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$")

ocr = PaddleOCR(
    use_doc_orientation_classify=False,
    use_doc_unwarping=False,
    use_textline_orientation=False,
    text_detection_model_name="PP-OCRv5_mobile_det",
    text_recognition_model_name="PP-OCRv5_mobile_rec",
)

# Paddle's predictor is not safe across threads: every request is handled by one worker thread.
jobs = queue.Queue()


def ocr_worker():
    while True:
        arr, reply = jobs.get()
        try:
            results = ocr.predict(arr)
            reply.put((True, results))
        except Exception as err:
            reply.put((False, err))


threading.Thread(target=ocr_worker, daemon=True).start()


def decode_image(data_url):
    match = DATA_URL_RE.match(data_url.strip()) if isinstance(data_url, str) else None
    if not match:
        raise ValueError("invalid_image")
    try:
        raw = base64.b64decode(match.group(1), validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("invalid_image")
    if not raw:
        raise ValueError("invalid_image")
    if len(raw) > MAX_IMAGE_BYTES:
        raise ValueError("image_too_large")
    try:
        img = Image.open(io.BytesIO(raw))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except Exception:
        raise ValueError("invalid_image")
    return img


def run_ocr(image):
    reply = queue.Queue(maxsize=1)
    jobs.put((np.array(image), reply))
    ok, results = reply.get()
    if not ok:
        raise RuntimeError(str(results))

    lines = []
    for res in results:
        texts = res.get("rec_texts") or []
        scores = res.get("rec_scores") or []
        for i, text in enumerate(texts):
            cleaned = " ".join(str(text).split())
            if not cleaned:
                continue
            score = float(scores[i]) if i < len(scores) else 1.0
            if score < 0.35:
                continue
            lines.append(cleaned)
    return lines


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"{self.address_string()} - {fmt % args}", flush=True)

    def send_json(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"ok": True})
        else:
            self.send_json(404, {"error": "not_found"})

    def do_POST(self):
        if self.path != "/ocr":
            self.send_json(404, {"error": "not_found"})
            return
        try:
            length = int(self.headers.get("content-length") or 0)
            if length <= 0 or length > 9 * 1024 * 1024:
                self.send_json(413, {"error": "image_too_large"})
                return
            payload = json.loads(self.rfile.read(length))
            image = decode_image(payload.get("image") if isinstance(payload, dict) else None)
            lines = run_ocr(image)
            self.send_json(200, {"lines": lines, "text": "\n".join(lines)})
        except ValueError as err:
            self.send_json(400, {"error": str(err)})
        except Exception as err:
            print(f"ocr failed: {err}", flush=True)
            self.send_json(500, {"error": "ocr_failed"})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", 8000), Handler)
    print("paddleocr listening on :8000", flush=True)
    server.serve_forever()
