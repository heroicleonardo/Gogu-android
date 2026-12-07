import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android" / "app" / "src" / "main" / "res"


def make_gogu_png(size: int) -> bytes:
    rows = []
    cx = cy = size / 2.0
    r_corner = size * 0.22
    q = size * 0.27
    c_tl = (cx - q * 0.72, cy - q * 0.72)
    c_tr = (cx + q * 0.72, cy - q * 0.72)
    c_bl = (cx - q * 0.72, cy + q * 0.72)
    c_br = (cx + q * 0.72, cy + q * 0.72)
    rad = size * 0.145

    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            px, py = x + 0.5, y + 0.5
            dx = max(0.0, abs(px - cx) - (size * 0.46 - r_corner))
            dy = max(0.0, abs(py - cy) - (size * 0.46 - r_corner))
            dist = math.hypot(dx, dy) - r_corner
            if dist > 1.0:
                row.extend((0, 0, 0, 0))
                continue
            alpha = 255 if dist <= 0.0 else int(max(0.0, min(1.0, 1.0 - dist)) * 255)
            t = py / size
            r = int(14 + 12 * (1 - t))
            g = int(20 + 18 * (1 - t))
            b = int(38 + 26 * (1 - t))
            if math.hypot(px - c_tl[0], py - c_tl[1]) <= rad:
                r, g, b = 0xE5, 0x48, 0x4D
            if abs(px - c_tr[0]) <= rad * 0.92 and abs(py - c_tr[1]) <= rad * 0.92:
                r, g, b = 0x2B, 0x7F, 0xFF
            if abs(px - c_bl[0]) + abs(py - c_bl[1]) <= rad * 1.18:
                r, g, b = 0x22, 0xC5, 0x5E
            tx, ty = px - c_br[0], py - c_br[1]
            if -rad <= ty <= rad * 0.92 and abs(tx) <= ((ty + rad) / (1.92 * rad)) * (rad * 1.12):
                r, g, b = 0xF5, 0x9E, 0x0B
            row.extend((r, g, b, alpha))
        rows.append(bytes(row))

    raw = b"".join(rows)

    def chunk(ctype: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", zlib.crc32(ctype + data) & 0xFFFFFFFF)

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

if __name__ == "__main__":
    for folder, px in DENSITIES.items():
        target_dir = RES / folder
        if not target_dir.exists():
            continue
        png = make_gogu_png(px)
        for name in ("ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"):
            (target_dir / name).write_bytes(png)
    print("Generated Gogu Android mipmap launcher icons across all densities.")
