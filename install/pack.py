# 배포 zip 만들기: 한글 이름은 NFC + UTF-8 표시, 실행 권한 유지, 맥 찌꺼기 제외
import os, sys, zipfile, unicodedata
src, out = sys.argv[1], sys.argv[2]
base = os.path.dirname(os.path.abspath(src))
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for d, _, files in os.walk(src):
        for f in files:
            if f == ".DS_Store" or f.startswith("._"): continue
            fp = os.path.join(d, f)
            arc = unicodedata.normalize("NFC", os.path.relpath(fp, base))
            zi = zipfile.ZipInfo.from_file(fp, arc)
            zi.compress_type = zipfile.ZIP_DEFLATED
            with open(fp, "rb") as fh: z.writestr(zi, fh.read())
