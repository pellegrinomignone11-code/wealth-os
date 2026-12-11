#!/usr/bin/env python3
"""Build a static Cloudflare Pages ZIP. Requires Inkscape for the static PNG icons."""
from pathlib import Path
import datetime
import hashlib
import os
import json
import posixpath
import re
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).resolve().parent
OPTIONS = set(sys.argv[2:])
PHASE02 = '--phase02' in OPTIONS
TEST_DIRECTORY = '--test-directory' in OPTIONS
if len(sys.argv) < 2 or OPTIONS - {'--phase02', '--test-directory'} or (TEST_DIRECTORY and not PHASE02):
    raise SystemExit('usage: python3 engine/qa/iphone/build.py OUTPUT.zip [--phase02] or OUTPUT_DIR --phase02 --test-directory')
SCOPE = 'wealth-os/phase02' if PHASE02 else 'wealth-os/phase01'
CACHE_PREFIX = 'wealth-v5-accounts-qa-' if PHASE02 else 'wealth-v5-core-qa-'
RELEASE_SOURCE = ROOT / 'engine/accounts/qa' if PHASE02 else SOURCE
RELEASE_FILES = ['index.html', 'qa.css', 'icon.svg', 'qa.js', 'forms.js', 'signature.js', 'certification.js', 'automated.js'] if PHASE02 else [
    'index.html', 'qa.css', 'icon.svg', 'qa.js', 'cases.js'
]
IMPORT = re.compile(r"""(?:\bfrom\s+|\bimport\s*(?:\(\s*)?)['"](\.[^'"]+\.js)['"]""")
commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
assets = {f'{SCOPE}/{filename}': (RELEASE_SOURCE / filename).read_bytes() for filename in RELEASE_FILES}
if PHASE02:
    for filename in ('Manrope-Variable.woff2', 'OFL.txt'):
        assets[f'{SCOPE}/fonts/{filename}'] = (RELEASE_SOURCE / 'fonts' / filename).read_bytes()
    texture_path = Path('assets/signature/textures')
    for filename in ('signature-gold-wave.webp', 'signature-titanium-blue.webp', 'signature-champagne-bronze.webp'):
        assets[f'{SCOPE}/{texture_path.as_posix()}/{filename}'] = (ROOT / texture_path / filename).read_bytes()
assets[f'{SCOPE}/build-info.js'] = f'export const COMMIT = "{commit}"\n'.encode()


def add_dependencies(path, body):
    for relative in IMPORT.findall(body):
        resolved = Path(posixpath.normpath(posixpath.join(posixpath.dirname(path), relative)))
        key = resolved.as_posix()
        if key in assets:
            continue
        if PHASE02 and key.startswith(f'{SCOPE}/runner/'):
            data = (RELEASE_SOURCE / resolved.relative_to(SCOPE)).read_bytes()
        elif key.startswith(('wealth-os/engine/', 'wealth-os/js/')):
            data = (ROOT / resolved.relative_to('wealth-os')).read_bytes()
        else:
            raise RuntimeError(f'Unexpected runtime dependency: {key}')
        assets[key] = data
        add_dependencies(key, data.decode())


for key in [f'{SCOPE}/{name}' for name in RELEASE_FILES if name.endswith('.js')]:
    add_dependencies(key, assets[key].decode())
with tempfile.TemporaryDirectory() as work:
    for size in (180, 192, 512):
        png = Path(work) / f'icon-{size}.png'
        subprocess.run(['inkscape', str(RELEASE_SOURCE / 'icon.svg'), f'--export-width={size}',
                        f'--export-filename={png}'], check=True, capture_output=True)
        assets[f'{SCOPE}/{png.name}'] = png.read_bytes()
assets[f'{SCOPE}/manifest.webmanifest'] = json.dumps({
    'id': './', 'start_url': './', 'scope': './', 'display': 'standalone', 'lang': 'it',
    'name': 'Wealth OS V5 Accounts QA' if PHASE02 else 'Wealth OS V5 Core QA',
    'short_name': 'V5 ACCOUNTS QA' if PHASE02 else 'V5 CORE QA',
    'background_color': '#080a0d', 'theme_color': '#080a0d',
    'icons': [{'src': f'./icon-{size}.png', 'sizes': f'{size}x{size}', 'type': 'image/png'}
              for size in (192, 512)],
}, separators=(',', ':')).encode()
# Pages serves index.html at the slash-terminated directory URL.
fingerprints = {
    (f'/{SCOPE}/' if key == f'{SCOPE}/index.html' else f'/{key}'): hashlib.sha256(body).hexdigest()
    for key, body in sorted(assets.items())
}
worker = (SOURCE / 'worker.js').read_bytes()
if PHASE02:
    generated = datetime.datetime.fromtimestamp(
        int(os.environ.get('SOURCE_DATE_EPOCH', datetime.datetime.now(datetime.timezone.utc).timestamp())),
        datetime.timezone.utc).isoformat()
    manifest_id = hashlib.sha256(json.dumps(fingerprints, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    metadata = {'commit': commit, 'generatedAt': generated, 'assetManifestSha256': manifest_id}
    worker = (worker.replace(b'/wealth-os/phase01/', b'/wealth-os/phase02/')
              .replace(b'wealth-v5-core-qa-', CACHE_PREFIX.encode())
              .replace(b"postMessage('RC2')", b'postMessage(CACHE)'))

    worker += (
        '\nself.addEventListener("message", event => {\n'
        '  if (event.data === "qa-build-info") event.ports[0]?.postMessage('
        '{ ...' + json.dumps(metadata) + ', serviceWorker: CACHE })\n'
        '  if (event.data === "qa-asset-manifest") event.ports[0]?.postMessage(FILES)\n'
        '})\n'
    ).encode()

cache_id = hashlib.sha256(json.dumps(fingerprints).encode() + b'\0' + worker).hexdigest()[:20]
assets[f'{SCOPE}/sw.js'] = (f'const CACHE = "{CACHE_PREFIX}{cache_id}"\n'
                           f'const FILES = {json.dumps(fingerprints, indent=2)}\n').encode() + worker
for filename in ('qa-recovery.html', 'qa-recovery.js'):
    if PHASE02:
        content = (SOURCE / filename).read_text().replace('phase01/', 'phase02/').replace('V5 CORE QA', 'V5 ACCOUNTS QA')
        content = (content.replace('./qa-recovery.js', './accounts-qa-recovery.js')
                   .replace("event.data === 'RC2'", f"event.data === '{CACHE_PREFIX}{cache_id}'")
                   .replace('Worker RC2 attivo', 'Worker Conti e carte attivo')
                   .replace('RC2 non risulta attivo', 'La versione richiesta non risulta attiva')
                   .replace('caricamento di RC2', 'caricamento della nuova versione'))
        assets[f'wealth-os/accounts-{filename}'] = content.encode()
    else:
        assets[f'wealth-os/{filename}'] = (SOURCE / filename).read_bytes()
assets['_redirects'] = f'/ /{SCOPE}/ 302\n'.encode()
assets['_headers'] = (
    f'/{SCOPE}/sw.js\n  Cache-Control: no-cache\n/{SCOPE}/*\n  X-Robots-Tag: noindex, nofollow\n'
    f'/wealth-os/{"accounts-" if PHASE02 else ""}qa-recovery*\n  Cache-Control: no-cache\n  X-Robots-Tag: noindex, nofollow\n'
).encode()
if TEST_DIRECTORY:
    for name, body in sorted(assets.items()):
        member = Path(sys.argv[1]) / name
        member.parent.mkdir(parents=True, exist_ok=True)
        member.write_bytes(body)
else:
    with zipfile.ZipFile(sys.argv[1], 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for name, body in sorted(assets.items()):
            member = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            archive.writestr(member, body, compress_type=zipfile.ZIP_DEFLATED)
