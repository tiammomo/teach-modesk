"""Bundle the Git index and the matching web build, with no dependency trees."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
from zipfile import ZipFile

os.chdir(Path(__file__).resolve().parent.parent)
root = Path('.')
version = json.loads(Path('package.json').read_text(encoding='utf-8'))['version']
output = Path('releases') / f'teach-projects-{version}.zip'
output.parent.mkdir(exist_ok=True)
prefix = 'teach-projects/'
def git(*args):
    return subprocess.check_output(['git', *args])

if subprocess.call(['git', 'diff', '--quiet']):
    raise SystemExit('存在未暂存的修改，请确认本次发行的源码并重新构建。')
paths = [Path(f.decode()) for f in git('ls-files', '-z').split(b'\0') if f]
if not paths or Path('classroom.mjs') not in paths:
    raise SystemExit('请在包含完整源码的 Git 工作区打包。')
for f in paths:
    if any(part in {'.git','.venv','node_modules','releases','dist','__pycache__','playwright-report','test-results'}
           or part.startswith('.env') for part in f.parts) or f.is_symlink() or not f.is_file():
        raise SystemExit(f'不支持打包 {f}')

from distribution import apps, web_files, put, npm_notices, format_notices

for app in apps:
    paths.extend(web_files(app))

with ZipFile(output, 'w') as archive:
    for f in sorted(paths):
        data = f.read_bytes()
        if f.suffix == '.bat':
            data = data.replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
        put(archive, prefix + f.as_posix(), data, f.name=='start.command')
    put(archive, prefix + 'THIRD-PARTY-NOTICES.txt', format_notices(npm_notices()))
checksum = hashlib.sha256(output.read_bytes()).hexdigest()
Path(str(output)+'.sha256').write_text(checksum+'  '+output.name+'\n', encoding='ascii')
print(f'{output}  {output.stat().st_size/1024**2:.1f} MiB  {len(paths)+1} files')
print(checksum)
