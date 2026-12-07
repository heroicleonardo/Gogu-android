import os
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
OUT_ZIP = DIST / "Gogu-Android-Version.zip"

INCLUDE_TOP_FILES = [
    "package.json",
    "capacitor.config.json",
    "ANDROID_BUILD.md",
    "Start-Play-With-Friends-Online.bat",
]

INCLUDE_DIRS = [
    "www",
    "server",
    "scripts",
    "tests",
    "android",
    ".github",
]

SKIP_DIRS = {
    ".gradle",
    "build",
    ".idea",
}


def build_android_zip():
    DIST.mkdir(parents=True, exist_ok=True)
    if OUT_ZIP.exists():
        OUT_ZIP.unlink()

    prefix = "Gogu-Android"
    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zout:
        for fname in INCLUDE_TOP_FILES:
            fpath = ROOT / fname
            if fpath.exists():
                zout.write(fpath, f"{prefix}/{fname}")

        for dname in INCLUDE_DIRS:
            base = ROOT / dname
            if not base.exists():
                continue
            for cur, dirs, files in os.walk(base):
                dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
                for fname in files:
                    fpath = Path(cur) / fname
                    rel = fpath.relative_to(ROOT).as_posix()
                    zi = zipfile.ZipInfo(f"{prefix}/{rel}")
                    zi.compress_type = zipfile.ZIP_DEFLATED
                    is_exec = fname in ("gradlew",) or fname.endswith(".sh")
                    zi.external_attr = (0o100755 if is_exec else 0o100644) << 16
                    zi.create_system = 3
                    with open(fpath, "rb") as f:
                        zout.writestr(zi, f.read())

        # Bundle pure-JS ws dependency so `npm run preview:mobile` runs immediately without npm install
        ws_dir = ROOT / "node_modules" / "ws"
        if ws_dir.exists():
            for cur, _, files in os.walk(ws_dir):
                for fname in files:
                    fpath = Path(cur) / fname
                    rel = fpath.relative_to(ROOT).as_posix()
                    zout.write(fpath, f"{prefix}/{rel}")

    return OUT_ZIP


if __name__ == "__main__":
    z = build_android_zip()
    print(f"BUILT_ANDROID_ZIP: {z} ({z.stat().st_size / (1024 * 1024):.2f} MB)")
