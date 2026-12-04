# Reference QR matrix from the python `qrcode` package, for qa/v8-growth-unit.mjs: python qa/v8-qrcheck.py <text> <version> <mask>
import sys, json, qrcode
from qrcode.constants import ERROR_CORRECT_M
from qrcode.util import QRData, MODE_8BIT_BYTE
text, ver, mask = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
q = qrcode.QRCode(version=ver, error_correction=ERROR_CORRECT_M, border=0, mask_pattern=mask)
q.add_data(QRData(text.encode('utf-8'), mode=MODE_8BIT_BYTE))   # byte mode, as qr.ts
q.make(fit=False)
print(json.dumps([[1 if c else 0 for c in row] for row in q.modules]))
