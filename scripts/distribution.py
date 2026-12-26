"""Shared classroom assets and dependency notices for both archives."""
import json
from pathlib import Path
import stat
from zipfile import ZipInfo, ZIP_DEFLATED

root = Path('.')
package = json.loads(Path('package.json').read_text(encoding='utf-8'))
apps = [root, *map(Path, package['workspaces'])]


def web_files(app):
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
        if not (f.name.endswith(('.js.gz', '.css.gz', '.js.br', '.css.br')) and f.with_suffix('').is_file()) and f.suffix not in {'.html','.js','.css','.woff2','.svg','.png','.webp','.webmanifest'}:
            raise SystemExit(f'请检查构建产物 {f}')
        if f.suffix == '.woff2' and app!=root:
            shared = root / 'dist' / 'assets' / f.name
            if shared.is_file() and shared.read_bytes()==f.read_bytes():
                continue
        yield f


def npm_notices():
    notices = {}
    lock = json.loads(Path('package-lock.json').read_text(encoding='utf-8'))
    for rel, pkg in lock['packages'].items():
        if 'node_modules/' not in rel or pkg.get('link') or pkg.get('dev'):
            continue
        directory = Path(rel)
        if not directory.is_dir():
            if pkg.get('optional'):
                continue
            raise SystemExit(f'缺少依赖声明 {directory}')
        label = rel.split('node_modules/')[-1] + '@' + pkg['version']
        if label in notices:
            continue
        notices[label] = str(pkg.get('license', 'See package metadata')) + '\n' + licenses(directory)
    return notices


def licenses(directory):
    return '\n'.join(f.read_text(encoding='utf-8', errors='replace').strip()
                     for f in sorted(directory.iterdir()) if f.is_file() and
                     f.name.lower().startswith(('license', 'licence', 'notice', 'copyright', 'ofl', 'copying')))


def format_notices(values):
    return '\n\n'.join(label + '\n' + values[label] for label in sorted(values)).encode('utf-8')


def put(archive, path, data, executable=False, level=6):
    info = ZipInfo(path, (2026,1,1,0,0,0))
    info.create_system = 3
    info.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
    archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=level)
