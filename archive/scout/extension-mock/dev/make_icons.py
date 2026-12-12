"""Draws the Scout ring toolbar icons (16/32/48/128 px) with only the Python standard library."""
import math, os, struct, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'icons')

def lerp(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(len(a)))

# Ring colors from tokens.css: hairline track, then the amber arc fading in.
STOPS = [(0.00, (31, 41, 51, 40)), (0.58, (31, 41, 51, 40)), (0.66, (255, 45, 35, 160)),
         (0.71, (245, 165, 36, 255)), (0.79, (255, 208, 138, 255)), (0.84, (45, 90, 255, 150)),
         (0.92, (31, 41, 51, 40)), (1.00, (31, 41, 51, 40))]

def color_at(t):
    for (a, ca), (b, cb) in zip(STOPS, STOPS[1:]):
        if a <= t <= b:
            return lerp(ca, cb, (t - a) / (b - a) if b > a else 0)
    return STOPS[-1][1]

def draw(size):
    ss = 4
    n = size * ss
    cx = cy = n / 2
    outer = n / 2 - n * 0.04
    width = max(n * 0.16, ss * 2.2)
    inner = outer - width
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0.0, 0.0, 0.0, 0.0]
            for sy in range(ss):
                for sx in range(ss):
                    px, py = x * ss + sx + .5, y * ss + sy + .5
                    d = math.hypot(px - cx, py - cy)
                    if inner <= d <= outer:
                        ang = (math.atan2(px - cx, -(py - cy)) / (2 * math.pi)) % 1.0
                        r, g, b, a = color_at(ang)
                        a /= 255
                        acc[0] += r * a; acc[1] += g * a; acc[2] += b * a; acc[3] += a
            k = ss * ss
            a = acc[3] / k
            if a > 0:
                row += bytes([int(acc[0] / acc[3]), int(acc[1] / acc[3]), int(acc[2] / acc[3]), int(round(a * 255))])
            else:
                row += bytes([0, 0, 0, 0])
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')

os.makedirs(OUT, exist_ok=True)
for s in (16, 32, 48, 128):
    with open(os.path.join(OUT, 'ring-%d.png' % s), 'wb') as f:
        f.write(draw(s))
print('ok')
