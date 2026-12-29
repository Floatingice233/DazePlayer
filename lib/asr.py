#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""用 faster-whisper 把一段音频转成带时间轴的文本（SRT + JSON）。

用法：
    python asr.py --input a.wav --out prefix --model base --lang zh
产出：<prefix>.srt、<prefix>.json
进度：往 stderr 打 "PROGRESS <百分比或文字>"
"""
import argparse
import json
import os
import sys
import time
import wave


def load_wav(path):
    """自己读 16k 单声道 wav，避开 PyAV 版本兼容问题"""
    import numpy as np

    with wave.open(path, "rb") as w:
        if w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise RuntimeError("需要 16k 单声道 16bit wav（ffmpeg 转换时要 -ac 1 -ar 16000）")
        rate = w.getframerate()
        if rate != 16000:
            raise RuntimeError("采样率必须是 16000，当前 %d" % rate)
        raw = w.readframes(w.getnframes())
    audio = np.frombuffer(raw, dtype=np.int16).astype("float32") / 32768.0
    return audio


def srt_time(t):
    t = max(0.0, float(t))
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = int(t % 60)
    ms = int(round((t - int(t)) * 1000))
    if ms == 1000:
        ms = 999
    return "%02d:%02d:%02d,%03d" % (h, m, s, ms)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="base")
    ap.add_argument("--lang", default="zh")
    ap.add_argument("--cache", default="")
    ap.add_argument("--endpoint", default="https://hf-mirror.com")
    args = ap.parse_args()

    if args.endpoint:
        os.environ["HF_ENDPOINT"] = args.endpoint
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

    if not os.path.exists(args.input):
        print("ERROR 找不到音频文件: %s" % args.input, file=sys.stderr, flush=True)
        return 2

    print("PROGRESS 载入模型 %s …" % args.model, file=sys.stderr, flush=True)
    try:
        from faster_whisper import WhisperModel
    except Exception as e:  # noqa: BLE001
        print("ERROR 依赖缺失: %s" % e, file=sys.stderr, flush=True)
        return 3

    # 优先用已经落地的模型目录（<cache>/faster-whisper-<model>/model.bin），
    # 没有再让 faster-whisper 自己按名字去下（走 HF_ENDPOINT 镜像）。
    local_dir = ""
    if args.cache:
        cand = os.path.join(args.cache, "faster-whisper-%s" % args.model)
        if os.path.exists(os.path.join(cand, "model.bin")):
            local_dir = cand

    model_dir = args.cache or None
    try:
        if local_dir:
            print("PROGRESS 使用本地模型 %s" % local_dir, file=sys.stderr, flush=True)
            model = WhisperModel(local_dir, device="cpu", compute_type="int8")
        else:
            model = WhisperModel(
                args.model,
                device="cpu",
                compute_type="int8",
                download_root=model_dir,
            )
    except Exception as e:  # noqa: BLE001
        print("ERROR 模型加载失败: %s" % e, file=sys.stderr, flush=True)
        return 4

    print("PROGRESS 开始识别…", file=sys.stderr, flush=True)
    t0 = time.time()
    audio = load_wav(args.input)
    segments, info = model.transcribe(
        audio,
        language=(args.lang or None),
        vad_filter=True,
        beam_size=5,
        condition_on_previous_text=False,
    )
    total = float(getattr(info, "duration", 0) or 0)

    lines = []
    for seg in segments:
        text = (seg.text or "").strip()
        if text:
            lines.append(
                {
                    "start": round(float(seg.start), 2),
                    "end": round(float(seg.end), 2),
                    "text": text,
                }
            )
        if total > 0:
            pct = min(99, int(float(seg.end) / total * 100))
            print("PROGRESS %d" % pct, file=sys.stderr, flush=True)

    payload = {
        "model": args.model,
        "language": getattr(info, "language", args.lang),
        "duration": total,
        "elapsed": round(time.time() - t0, 1),
        "lines": lines,
    }
    with open(args.out + ".json", "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    with open(args.out + ".srt", "w", encoding="utf-8") as f:
        for i, ln in enumerate(lines, 1):
            f.write("%d\n%s --> %s\n%s\n\n" % (i, srt_time(ln["start"]), srt_time(ln["end"]), ln["text"]))

    print("PROGRESS 100", file=sys.stderr, flush=True)
    print("OK %s.json" % args.out, flush=True)
    print("OK %s.srt" % args.out, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
