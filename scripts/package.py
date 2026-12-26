"""Bundle the Git index and the matching web build, with no dependency trees."""
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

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

apps = [f.parent for f in paths if f.name=='package-lock.json']
notices = {}
for app in apps:
    dist = app / 'dist'
    if app == Path('teach-landesk'):
        # A classic script also works from an offline file:// demo.
        bundle = app / 'web' / 'workspace.js'
        if not bundle.is_file() or bundle.is_symlink() or not bundle.stat().st_size:
            raise SystemExit(f'请先构建 {app}')
        assets = [bundle]
    else:
        if not (dist / 'index.html').is_file():
            raise SystemExit(f'请先构建 {app}')
        assets = sorted(dist.rglob('*'))
    for f in assets:
        if f.is_symlink():
            raise SystemExit(f'构建目录包含符号链接 {f}')
        if not f.is_file():
            continue
        if f.suffix not in {'.html','.js','.css','.woff2','.svg','.png','.webp','.webmanifest'}:
            raise SystemExit(f'请检查构建产物 {f}')
        if f.suffix == '.woff2' and app!=root:
            shared = root / 'dist' / 'assets' / f.name
            if shared.is_file() and shared.read_bytes()==f.read_bytes():
                continue
        paths.append(f)
    lock = json.loads((app / 'package-lock.json').read_text(encoding='utf-8'))
    for rel, pkg in lock['packages'].items():
        if not rel or pkg.get('dev'):
            continue
        directory = app / rel
        if not directory.is_dir():
            if pkg.get('optional'):
                continue
            raise SystemExit(f'缺少依赖声明 {directory}')
        label = rel.split('node_modules/')[-1] + '@' + pkg['version']
        if label in notices:
            continue
        files = [f for f in sorted(directory.iterdir()) if f.is_file() and
                 f.name.lower().startswith(('license', 'licence', 'notice', 'copyright', 'ofl', 'copying'))]
        notices[label] = [str(pkg.get('license', 'See package metadata'))] + [
            f.read_text(encoding='utf-8',errors='replace').strip() for f in files]
thirdparty = '\n\n'.join(label+'\n'+'\n'.join(notices[label]) for label in sorted(notices))

def put(archive, path, data, executable=False):
    info = ZipInfo(prefix + path, (2026,1,1,0,0,0))
    info.create_system = 3
    info.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
    archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)

with ZipFile(output, 'w') as archive:
    for f in sorted(paths):
        data = f.read_bytes()
        if f.suffix == '.bat':
            data = data.replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
        put(archive, f.as_posix(), data, f.name=='start.command')
    put(archive, 'THIRD-PARTY-NOTICES.txt',thirdparty.encode('utf-8'))
checksum = hashlib.sha256(output.read_bytes()).hexdigest()
Path(str(output)+'.sha256').write_text(checksum+'  '+output.name+'\n', encoding='ascii')
print(f'{output}  {output.stat().st_size/1024**2:.1f} MiB  {len(paths)+1} files')
print(checksum)
