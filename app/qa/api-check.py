"""End-to-end check of a Bolo API: sign-in, tutor reply, time to first sound, speech-to-text.

    python qa/api-check.py [base-url] [mobile] [code]

base-url  default http://127.0.0.1:8787
mobile    10-digit number to sign in with (default 9000000001). On a local dev server the code comes back in the
          answer; on production pass the test number and its fixed code, or the script stops after the sign-in checks.
"""
import json, sys, time, urllib.error, urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8787').rstrip('/')
MOBILE = sys.argv[2] if len(sys.argv) > 2 else '9000000001'
CODE = sys.argv[3] if len(sys.argv) > 3 else ''
TOKEN = ''
UA = {'User-Agent': 'bolo-check/1.0'}


def call(path, body=None, raw=False, headers=None):
    h = {'Content-Type': 'application/json', **UA, **(headers or {})}
    if TOKEN:
        h['Authorization'] = 'Bearer ' + TOKEN
    req = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode('utf-8'), headers=h)
    t = time.time()
    try:
        r = urllib.request.urlopen(req, timeout=120)
        data = r.read()
        return r.status, (data if raw else json.loads(data)), int((time.time() - t) * 1000), dict(r.headers)
    except urllib.error.HTTPError as e:
        data = e.read()
        try:
            data = json.loads(data)
        except Exception:
            data = data[:200]
        return e.code, data, int((time.time() - t) * 1000), {}


def show(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (('  ' + detail) if detail else ''))
    return ok


fails = 0
s, j, ms, _ = call('/api/health')
fails += not show('health', s == 200 and j.get('ok'), json.dumps({k: j.get(k) for k in ('llm', 'stt', 'mithi', 'auth', 'sms')}))
AUTH = bool(j.get('auth'))

s, j, ms, _ = call('/api/chat', {'messages': [{'role': 'user', 'content': 'hi'}]})
fails += not show('chat without sign-in is refused' if AUTH else 'chat without sign-in is open (dev server)', (s == 401) if AUTH else (s == 200), f'http {s}')
s, j, ms, _ = call('/api/auth/otp/send', {'mobile': '12345'})
fails += not show('bad number refused', s == 400 and j.get('error') == 'BAD_NUMBER', f'http {s}')
s, j, ms, _ = call('/api/auth/otp/send', {'mobile': MOBILE})
fails += not show('send code', s == 200 and j.get('ok'), f'http {s} {ms} ms' + (' (dev code returned)' if j.get('devCode') else '') + ('' if s == 200 else ' ' + str(j)))
code = CODE or (j.get('devCode') if isinstance(j, dict) else '') or ''
s2, j2, _, _ = call('/api/auth/otp/send', {'mobile': MOBILE})
fails += not show('second send within 30 s refused', s2 == 429, f'http {s2}')
s2, j2, _, _ = call('/api/auth/otp/verify', {'mobile': MOBILE, 'code': '000000' if code != '000000' else '111111'})
fails += not show('wrong code refused', s2 == 400 and j2.get('error') == 'WRONG_CODE', f'http {s2} {j2}')
if not code:
    print('no code available: stopping after the sign-in checks'); sys.exit(1 if fails else 0)
s, j, ms, _ = call('/api/auth/otp/verify', {'mobile': MOBILE, 'code': code})
ok = s == 200 and j.get('token')
fails += not show('verify code', ok, f'http {s} {ms} ms')
if not ok:
    sys.exit(1)
TOKEN = j['token']
s2, j2, _, _ = call('/api/auth/otp/verify', {'mobile': MOBILE, 'code': code})
fails += not show('code works only once', s2 == 400, f'http {s2}')
s, j, ms, _ = call('/api/auth/profile', {'name': 'Check'})
fails += not show('save name', s == 200)

# ---- tutor turn and time to first sound
profile = {'name': 'Check', 'learnLang': 'en', 'explainLang': 'hi', 'level': 'A2', 'goals': ['confidence']}
turn = {'messages': [{'role': 'user', 'content': 'Yesterday I go to market and buyed two mango.'}], 'companion': {'name': 'Kai', 'role': 'The Chill Buddy', 'personality': 'relaxed, funny'}, 'voice': 'anirban', 'profile': profile, 'mode': 'chat'}
t0 = time.time()
s, j, chat_ms, _ = call('/api/chat', turn)
ok = s == 200 and j.get('reply') and not j.get('degraded')
fails += not show('tutor reply', ok, f'{chat_ms} ms  correction={"yes" if j.get("correction") else "no"}')
chunks = j.get('chunks') or []
print('      reply  :', j.get('reply'))
print('      pieces :', chunks)
first_ms = None
for i, c in enumerate(chunks):
    s, wav, ms, hd = call('/api/tts', {'text': c, 'lang': 'en', 'voice': 'anirban'}, raw=True)
    okc = s == 200 and wav[:4] == b'RIFF'
    audio_ms = int((len(wav) - 44) / 48) if okc else 0
    if i == 0:
        first_ms = int((time.time() - t0) * 1000) - chat_ms
        open('qa/_first.wav', 'wb').write(wav if okc else b'')
    fails += not show(f'voice piece {i + 1}', okc, f'{ms:5d} ms wait | {audio_ms:5d} ms of audio | {hd.get("X-Tts", "")} | {c[:44]}')
if first_ms is not None:
    print(f'      FIRST SOUND {first_ms} ms after the reply arrived ({chat_ms + first_ms} ms after the learner stopped, before speech-to-text)')
s, wav, ms, hd = call('/api/tts', {'text': chunks[0] if chunks else 'Nice!', 'lang': 'en', 'voice': 'anirban'}, raw=True)
fails += not show('same piece again comes from cache', s == 200 and 'synth' not in hd.get('X-Tts', 'synth'), f'{ms} ms | {hd.get("X-Tts", "")}')
s, wav, ms, hd = call('/api/tts', {'text': 'नमस्ते, आज आप कैसे हैं?', 'lang': 'hi', 'voice': 'vasant'}, raw=True)
fails += not show('Hindi voice', s == 200 and wav[:4] == b'RIFF', f'{ms} ms | {hd.get("X-Tts", "")}')
s, j, ms, _ = call('/api/tts', {'text': 'Bonjour', 'lang': 'fr'})
fails += not show('unsupported language falls back', s == 422 and j.get('fallback') is True, f'http {s}')

# ---- speech to text round trip (the first voice piece back through Whisper)
try:
    wav = open('qa/_first.wav', 'rb').read()
    b = '----bolocheck'
    body = (f'--{b}\r\nContent-Disposition: form-data; name="lang"\r\n\r\nen\r\n--{b}\r\nContent-Disposition: form-data; name="audio"; filename="s.wav"\r\nContent-Type: audio/wav\r\n\r\n').encode() + wav + f'\r\n--{b}--\r\n'.encode()
    req = urllib.request.Request(BASE + '/api/stt', data=body, headers={'Content-Type': f'multipart/form-data; boundary={b}', 'Authorization': 'Bearer ' + TOKEN, **UA})
    t = time.time(); r = json.loads(urllib.request.urlopen(req, timeout=60).read())
    fails += not show('speech to text', bool(r.get('text')), f'{int((time.time() - t) * 1000)} ms  heard: {r.get("text")}')
except Exception as e:
    fails += not show('speech to text', False, str(e)[:120])

s, j, ms, _ = call('/api/auth/signout', {})
s2, j2, _, _ = call('/api/auth/me')
fails += not show('sign out kills the session', s == 200 and s2 == 401, f'signout {s}, me {s2}')
print('\nRESULT:', 'ALL PASS' if not fails else f'{fails} FAILED')
sys.exit(1 if fails else 0)
