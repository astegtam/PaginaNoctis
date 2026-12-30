"""Generate the file list only after validating the Windows release archive."""
import hashlib, json, sys, zipfile
from pathlib import Path

archive = Path(sys.argv[1])
expected = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
if archive.name != 'electron-v45.8.2-win32-x64.zip':
    raise ValueError('Wrong release')
with archive.open('rb') as f:
    if hashlib.file_digest(f, 'sha256').hexdigest() != expected:
        raise ValueError('Archive SHA-256 mismatch')
files = {}
with zipfile.ZipFile(archive) as z:
    for member in z.infolist():
        if not member.is_dir():
            with z.open(member) as f:
                files[member.filename] = dict(size=member.file_size, sha256=hashlib.file_digest(f,'sha256').hexdigest())
print(json.dumps(files, indent=2, sort_keys=True))
