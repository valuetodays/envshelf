"""Reconstructed synthetic maps from RES-04.02 sections 4 and 7, plus new probes."""
import random

VALUES = [
    "", "hello", "00123", "false", "null", "a b", " a ", " ", "\tx\t", "\xa0x\xa0",
    "\u3000x\u3000", "中文🌐", "é", "e\u0301", "a\u2028b\u2029c", "x#y", "$BASE",
    "${BASE:-default}", "$100", "it's \"ok\"", "it's", 'say "hi"', r"a\nb",
    r"C:\test\new", "end\\", r"\\server\share", "a\nb", "a\r\nb", "a\rb", "\nx\n",
    "first\nES_PROBE_EXTRA=middle\nlast", "-----BEGIN TEST-----\naaaa\n-----END TEST-----",
    '{"n":1}', """{"a":"'#$BASE"}""", " '\"#${BASE}\\né ", chr(96)+"text"+chr(96), "=a=b",
]
SPACE = (" \t\v\f\n\x85\xa0\u1680" + "".join(map(chr, range(0x2000, 0x200b)))
         + "\u2028\u2029\u202f\u205f\u3000\ufeff\x1c\x1d\x1e\x1f\u180e\u200b")


def examples():
    rng = random.Random(403)
    whitespace = {}
    for c in SPACE:
        for i, v in enumerate([c+"a", "a"+c, "a"+c+"b", c+"#", "$"+c, c+'"', "'"+c,
                               "\\"+c, c+"\\x", c+"$", "#"+c, '"'+c, c+"'"]):
            whitespace[f"W{ord(c)}_{i}"] = v
    bad = (28, 29, 34, 35)
    positive = {
        "C01": {f"V{i:02}": v for i, v in enumerate(VALUES, 1) if i not in bad},
        "C02": dict(A="'quoted'", B="it's #", C="\ufeffx", D=" ${BASE} ", E="x\ny",
                    F="after", G="\\$", H='"test"', I="a'\nb", J="end"),
        "C03": {f"K{i}": "a"+c+"b" for i, c in enumerate("\v\f\x1b\b")},
        "C04": {"K"*128: "long", "_": "underscore", "a": "lower", "A": "upper", "a1": "digit"},
        "C05": {"UNICODE": "é"*32768},
        "C06": {f"KEY{i:08}": str(i) for i in range(1000)},
        "C07": {f"KEY{i:08}": "x"*(1048 + int(i < 576)) for i in range(1000)},
        "C08": {},
        "C10": dict(constructor="a", toString="b", hasOwnProperty="c", proto="d"),
        "Space": whitespace,
        "Adjacent": dict(A="", B=VALUES[30], C="after", D=""),
        "Runtime": dict(PATH="/usr/local/bin:/usr/bin:/bin", NODE_OPTIONS="", COMPOSE_PARALLEL_LIMIT="2"),
        "Separators": dict(A='x\u2028"a"', B="x\u2029'a'\u2028y", C="x\u2028"+chr(96)+"a"+chr(96)),
        "Random": {f"R{i}": "".join(rng.choices("abc #\n$\\\"é", k=32))+"z" for i in range(64)},
    }
    negative = {
        "C09": {"GOOD": "ok", "__proto__": "bad"},
        "N01": {"GOOD": "ok", **{f"V{i}": VALUES[i-1] for i in bad}},
        "Count": dict(positive["C06"], EXTRA=""),
        "Size": {"K": "é"*32768+"x"},
        "Total": dict(positive["C07"], KEY00000000="x"*1050),
        "Mixed": {"bad-key": "x", "K": "#\\", "Z": "\0", "A": "ok"},
    }
    return positive, negative
