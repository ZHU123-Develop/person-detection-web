# -*- coding: utf-8 -*-
import os, sys, threading
sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')
import uuid
import time
from pathlib import Path

print(f"Python: {sys.executable}", file=sys.stderr)
print(f"Encoding: {sys.getdefaultencoding()}", file=sys.stderr)
print("Starting Flask app...", file=sys.stderr)

import cv2
import numpy as np
from flask import Flask, render_template, request, jsonify, send_from_directory
from ultralytics import YOLO

# ---------------------------------------------------------------------------
# App setup
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
RESULTS_DIR = BASE_DIR / "results"

for d in (UPLOAD_DIR, RESULTS_DIR):
    d.mkdir(exist_ok=True)

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB

ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp"}

# File "magic bytes" for validation — maps extension → expected leading bytes
_MAGIC_BYTES = {
    "jpg": b"\xff\xd8\xff",
    "jpeg": b"\xff\xd8\xff",
    "png": b"\x89PNG\r\n\x1a\n",
    "webp": b"RIFF",
}

# ---------------------------------------------------------------------------
# YOLO model cache — loaded lazily on first detection
# ---------------------------------------------------------------------------
_model = None
_model_lock = threading.Lock()


def get_model() -> YOLO:
    """Return the cached YOLO model, downloading/loading it on first call (thread-safe)."""
    global _model
    if _model is None:
        with _model_lock:
            if _model is None:  # double-check after acquiring lock
                _model = YOLO(str(BASE_DIR / "yolo11n.pt"))  # ~6 MB, fast inference
    return _model


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _allowed_file(name: str) -> bool:
    return "." in name and name.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def _validate_image_content(data: bytes) -> bool:
    """Validate that *data* is actually an image by checking magic bytes."""
    if data.startswith(b"\xff\xd8\xff"):
        return True  # JPEG
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return True  # PNG
    if data[:4] == b"RIFF" and len(data) > 8 and data[8:12] == b"WEBP":
        return True  # WebP
    return False


def _run_detection(image_bytes: bytes, conf: float = 0.5):
    """Run YOLO person detection on raw image bytes.

    Args:
        image_bytes: Raw image file bytes.
        conf: Confidence threshold (0.0–1.0).

    Returns (detections: list[dict], annotated_image_path: str).
    """
    model = get_model()

    nparr = np.frombuffer(image_bytes, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Unable to decode image")

    # Run inference with given confidence threshold
    results = model(img, verbose=False, conf=conf)

    persons = []
    annotated = img.copy()

    for result in results:
        boxes = result.boxes
        if boxes is None:
            continue
        for i in range(len(boxes)):
            cls = int(boxes.cls[i].item())
            if cls != 0:  # COCO class 0 = person
                continue

            xyxy = boxes.xyxy[i].cpu().numpy().astype(int)
            conf = float(boxes.conf[i].item())
            x1, y1, x2, y2 = xyxy
            w, h = x2 - x1, y2 - y1

            # Draw bounding box
            color = (0, 200, 0)
            cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 2)
            label = f"Person {conf:.2f}"
            cv2.putText(
                annotated, label,
                (x1, max(y1 - 6, 10)),
                cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 2,
            )

            persons.append({
                "x": int(x1),
                "y": int(y1),
                "w": int(w),
                "h": int(h),
                "confidence": round(conf, 4),
                "label": "person",
            })

    # Save annotated image
    name = f"detect_{uuid.uuid4().hex[:8]}.jpg"
    out_path = RESULTS_DIR / name
    cv2.imwrite(str(out_path), annotated)

    return persons, str(out_path.relative_to(BASE_DIR))


# ---------------------------------------------------------------------------
# Periodic cleanup — keep at most N newest files in results/ and uploads/
# ---------------------------------------------------------------------------

_MAX_RESULTS = 50          # keep at most this many result images
_MAX_UPLOADS = 20           # keep at most this many uploaded files


def _cleanup_dir(directory: Path, max_count: int) -> None:
    """Remove oldest files from *directory* so that at most *max_count* remain."""
    files = sorted(directory.iterdir(), key=lambda f: f.stat().st_mtime)
    for old_file in files[:max(len(files) - max_count, 0)]:
        try:
            old_file.unlink()
        except OSError:
            pass


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/detect", methods=["POST"])
def detect():
    # Validate file field
    if "image" not in request.files:
        return jsonify({"success": False, "error": "No image uploaded"}), 400

    file = request.files["image"]
    if file.filename == "":
        return jsonify({"success": False, "error": "No file selected"}), 400
    if not _allowed_file(file.filename):
        return jsonify({"success": False, "error": "Unsupported file type"}), 400

    image_bytes = file.read()

    # Validate actual image content (not just extension)
    if not _validate_image_content(image_bytes):
        return jsonify({"success": False, "error": "File is not a valid image"}), 400

    # Confidence threshold (default 0.5)
    try:
        conf = float(request.form.get("conf", 0.5))
        conf = max(0.01, min(0.99, conf))
    except (TypeError, ValueError):
        conf = 0.5

    start = time.time()
    try:
        persons, annotated_rel = _run_detection(image_bytes, conf=conf)
    except Exception as e:
        return jsonify({"success": False, "error": f"Detection failed — {str(e)}"}), 500

    elapsed = time.time() - start

    # Clean up result & upload dirs (keep only the newest N files)
    _cleanup_dir(RESULTS_DIR, _MAX_RESULTS)
    _cleanup_dir(UPLOAD_DIR, _MAX_UPLOADS)

    return jsonify({
        "success": True,
        "person_count": len(persons),
        "detections": persons,
        "annotated_image": f"/{annotated_rel}",
        "elapsed_ms": round(elapsed * 1000, 1),
        "conf_used": conf,
    })


# Serve result images directly from disk
@app.route("/results/<path:filename>")
def serve_result(filename):
    return send_from_directory(RESULTS_DIR, filename)


if __name__ == "__main__":
    print("Loading model... (this may take a moment)", file=sys.stderr)
    get_model()
    print("Model loaded. Flask running at http://127.0.0.1:5000", file=sys.stderr)
    app.run(host="127.0.0.1", port=5000, debug=False)