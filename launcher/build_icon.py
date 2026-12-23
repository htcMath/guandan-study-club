"""Regenerate Guandan.icns from the project's icon.svg on macOS.

Only AppKit, the command-line tools and the Python standard library are used.
No application is started and no network or developer credentials are required.
"""
from pathlib import Path
import struct
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ICON = HERE / "Guandan.icns"
SOURCE = HERE.parent / "icon.svg"
FRAMES = {"icp4": 16, "icp5": 32, "ic07": 128, "ic08": 256, "ic09": 512,
          "ic11": 32, "ic12": 64, "ic13": 256, "ic14": 512, "ic10": 1024}

RENDER = r"""
#import <AppKit/AppKit.h>
int main(int argc, char **argv) {
    if (argc != 4) return 1;
    @autoreleasepool {
        NSImage *icon = [[NSImage alloc] initWithContentsOfFile:@(argv[1])];
        if (!icon) return 2;
        int side = atoi(argv[3]);
        NSBitmapImageRep *pixels = [[NSBitmapImageRep alloc]
            initWithBitmapDataPlanes:NULL pixelsWide:side pixelsHigh:side
            bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO
            colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
        NSGraphicsContext *ctx = [NSGraphicsContext graphicsContextWithBitmapImageRep:pixels];
        if (!ctx) return 3;
        NSRect box = NSMakeRect(0, 0, side, side);
        [NSGraphicsContext saveGraphicsState];
        [NSGraphicsContext setCurrentContext:ctx];
        CGContextClearRect(ctx.CGContext, box);
        [icon drawInRect:box];
        [NSGraphicsContext restoreGraphicsState];
        NSData *data = [pixels representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
        return [data writeToFile:@(argv[2]) atomically:YES] ? 0 : 4;
    }
}
"""


def pack_png(raw, side):
    """Keep only the four required image blocks, never author or EXIF metadata."""
    if raw[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack_from(">II", raw, 16) != (side, side):
        raise ValueError("Unexpected icon rendering")
    clean = bytearray(raw[:8])
    offset = 8
    while offset < len(raw):
        length, kind = struct.unpack_from(">I4s", raw, offset)
        end = offset + length + 12
        if kind in {b"IHDR", b"sRGB", b"IDAT", b"IEND"}:
            clean.extend(raw[offset:end])
        offset = end
    if offset != len(raw) or clean[-8:-4] != b"IEND":
        raise ValueError("Truncated icon frame")
    return bytes(clean)


def block(name, payload):
    return struct.pack(">4sI", name.encode("ascii"), len(payload) + 8) + payload


def build():
    with tempfile.TemporaryDirectory(prefix="guandan-icon-") as directory:
        temp = Path(directory)
        src, renderer, frame = temp / "render.m", temp / "render", temp / "frame.png"
        src.write_text(RENDER, encoding="utf-8")
        subprocess.run(["clang", "-fobjc-arc", "-framework", "AppKit",
                        src, "-o", renderer], check=True)
        frames = {}
        for side in sorted(set(FRAMES.values())):
            subprocess.run([renderer, SOURCE, frame, str(side)], check=True)
            frames[side] = pack_png(frame.read_bytes(), side)
        data = block("icns", b"".join(block(name, frames[side]) for name, side in FRAMES.items()))
        check = temp / "check.icns"
        check.write_bytes(data)
        # Verify that AppKit can read back the assembled container.
        subprocess.run([renderer, check, frame, "256"], check=True)
        pack_png(frame.read_bytes(), 256)
        ICON.write_bytes(data)


if __name__ == "__main__":
    build()
