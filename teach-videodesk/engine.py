"""Opt-in local speech adapter. The browser sends only the selected PCM samples."""
import base64
import binascii
import http.client
import io
import json
import math
import os
import secrets
import wave

RATE = 16000


def _captions(answer, duration):
    segments = answer.get("segments")
    if not segments:
        segments = [dict(start=0, end=duration, text=answer.get("text"))]
    if not isinstance(segments, list) or len(segments) > 256:
        raise ValueError("转写服务返回的字幕段过多或格式有误。")
    result = []
    last = 0
    for segment in segments:
        if not isinstance(segment, dict):
            raise ValueError("无法读取转写服务返回的字幕段。")
        a, b, txt = (segment.get(key) for key in ("start", "end", "text"))
        if not isinstance(txt, str) or not txt.strip():
            continue
        if not all(type(x) in (int, float) and math.isfinite(x) for x in (a, b)):
            raise ValueError("字幕时间码有误。")
        start = round(max(last, a), 3)
        end = round(min(b, duration), 3)
        if end <= start:
            continue
        text = " ".join(txt.split())
        pieces = [text[i:i+64] for i in range(0, len(text), 64)]
        if len(result)+len(pieces)>256 or (end-start)*1000 < len(pieces):
            raise ValueError("转写文本过长，请缩短片段。")
        for index, piece in enumerate(pieces):
            left = start + (end-start)*index/len(pieces)
            right = start + (end-start)*(index+1)/len(pieces)
            result.append(dict(start=round(left, 3), end=round(right, 3), lines=[piece]))
        last = end
    if not result:
        raise ValueError("片段中没有识别到语音。")
    return result


def run(params, device):
    if set(params) != {"pcm"} or not isinstance(params["pcm"], str) or len(params["pcm"]) > 1280000:
        raise ValueError("请提交不超过 30 秒的单声道音轨。")
    try:
        audio = base64.b64decode(params["pcm"], validate=True)
    except binascii.Error as exc:
        raise ValueError("音频编码有误。") from exc
    if not 3200 <= len(audio) <= 2*RATE*30 or len(audio) % 2:
        raise ValueError("音频片段须为 0.1 至 30 秒。")
    port = os.getenv("DESK_ASR_PORT", "")
    model = os.getenv("DESK_ASR_MODEL", "")
    if not port.isdecimal() or not 1024 <= int(port) <= 65535 or not model:
        raise ValueError("请先配置本机转写服务，或使用导入 SRT。")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", ""))
        wav.writeframes(audio)
    boundary = secrets.token_hex(24)
    body = bytearray()
    for key, value in (("model", model), ("response_format", "verbose_json")):
        body.extend(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
    body.extend(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="clip.wav"\r\n'.encode())
    body.extend(b"Content-Type: audio/wav\r\n\r\n")
    body.extend(buf.getvalue())
    body.extend(f"\r\n--{boundary}--\r\n".encode())
    conn = http.client.HTTPConnection("127.0.0.1", int(port), timeout=60)
    try:
        conn.request("POST", "/v1/audio/transcriptions", body,
                     {"Content-Type": "multipart/form-data; boundary="+boundary})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError(f"本机转写服务返回 HTTP {response.status}。")
        raw = response.read(512 * 1024 + 1)
        if len(raw) > 512 * 1024:
            raise ValueError("转写结果过大。")
        answer = json.loads(raw)
        if not isinstance(answer, dict):
            raise ValueError("请确认转写服务提供 verbose_json。")
    except (OSError, http.client.HTTPException, json.JSONDecodeError) as exc:
        raise ValueError("无法读取本机转写服务的响应，请检查端口和模型。") from exc
    finally:
        conn.close()
    return {"entries": _captions(answer, len(audio) / (RATE*2))}
