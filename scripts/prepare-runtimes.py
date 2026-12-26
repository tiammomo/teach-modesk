"""Prepare MoDesk runtime files. See docs/runtimes.md for provenance and usage."""
import argparse
import hashlib
from io import BytesIO
from pathlib import Path, PurePosixPath
import stat
import subprocess
import tarfile
import tempfile
import zipfile

BIN = Path(__file__).resolve().parents[1] / 'bin'
CACHE = BIN / 'runtime-cache'
OUT = BIN / 'runtimes'
MAX_ARCHIVE = 40 * 1024**2
RESERVED = {'AUX', 'CON', 'NUL', 'PRN', 'CONIN$', 'CONOUT$'} | {
    prefix + digit for prefix in ('COM', 'LPT') for digit in '123456789¹²³'
}

NODE = 'https://nodejs.org/dist/v22.24.0/node-v22.24.0-'
PYTHON = 'https://releases.astral.sh/github/python-build-standalone/releases/download/20261201/cpython-3.12.16%2B20261201-'
WHEEL = 'https://files.pythonhosted.org/packages/'
SOURCES = {
    'linux-amd64': [
        (NODE + 'linux-x64.tar.xz',
         'd97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2'),
        (PYTHON + 'x86_64-unknown-linux-gnu-install_only_stripped.tar.gz',
         '9c494efad4224aa6f6ed2e0083ff26abd2a743c6698451fd99758974b453a617'),
        (WHEEL + '99/61/522b973ba38987b22a4a71beaed2ea6ac9fd4f687baaa2bc9a45100625e0/numpy-2.5.5-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl',
         '704d819265e5d1064d932968e9ee85fff2103ccc78c05b878c06943ba27b8507'),
    ],
    'windows-amd64': [
        (NODE + 'win-x64.zip',
         '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'),
        (PYTHON + 'x86_64-pc-windows-msvc-install_only_stripped.tar.gz',
         '952f83b16f7e8023bac5e1c48dba9e4c1b9a14d63341eb5433c05869093acb97'),
        (WHEEL + 'd1/71/b1ce51834c21020d189332979d38ba7350eb6cd7ca8c8ec424a663b0ca6f/numpy-2.5.5-cp312-cp312-win_amd64.whl',
         '919eb420662b0b4ba34889df503f3d5329775b0c1d5f7e5f5af4fba8315b1e30'),
    ],
    'darwin-arm64': [
        (NODE + 'darwin-arm64.tar.xz',
         'f9ae3f7a1f6b2824904a30a5c9bb0b9cd9ef0d8fbc1f1c9545adaa5bc8f071b8'),
        (PYTHON + 'aarch64-apple-darwin-install_only_stripped.tar.gz',
         '36a3944fac60849b70a557f7b3ae6bbe71ffd8776a903b836e9517067de83f65'),
        (WHEEL + '5c/f4/06db317e93dd6d618786004c1761214b113832bb77294c8513776956702a/numpy-2.5.5-cp312-cp312-macosx_11_0_arm64.whl',
         'b96e9ee49ccbdb5676359f852a4497f7a9c5df6c377d8877f5330d6fd3ff42e4'),
    ],
}


def verified(path, digest):
    if path.is_symlink() or not path.is_file():
        return None
    with path.open('rb') as file:
        data = file.read(MAX_ARCHIVE + 1)
    if len(data) <= MAX_ARCHIVE and hashlib.sha256(data).hexdigest() == digest:
        return BytesIO(data)
    return None


def fetch(url, digest, offline):
    """Only extract the exact bytes that passed verification, including cache hits."""
    filename = url.rsplit('/', 1)[1].replace('%2B', '+')
    cached = CACHE / filename
    data = verified(cached, digest)
    if data is None:
        if offline:
            raise ValueError(f'缓存缺失或 SHA-256 校验失败 {filename}')
        with tempfile.TemporaryDirectory(dir=CACHE) as directory:
            path = Path(directory) / filename
            subprocess.run([
                'curl', '--disable', '--proto', '=https', '--proto-redir', '=https',
                '-fsSL', '--retry', '3', '--max-time', '300', '--max-filesize', str(MAX_ARCHIVE),
                '-o', str(path), url,
            ], check=True)
            data = verified(path, digest)
            if data is None:
                raise ValueError(f'SHA-256 校验失败 {filename}')
            path.replace(cached)
    print('已校验', filename, flush=True)
    return data


def safe_name(name):
    """Reject ambiguous separators and paths before deciding which entries to keep."""
    if not name or '\\' in name or ':' in name or '\x00' in name:
        raise ValueError(f'归档路径无效 {name!r}')
    for part in name.split('/'):
        if (not part or part.endswith(('.', ' ')) or part.partition('.')[0].rstrip().upper() in RESERVED
                or any(ord(c) < 32 or c in '<>"|?*' for c in part)):
            raise ValueError(f'归档路径无效 {name!r}')
    return PurePosixPath(name)


class Output:
    def __init__(self, root):
        self.root = root
        self.remaining = 320 * 1024**2

    def write(self, name, stream, executable=False):
        path = self.root / safe_name(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        with stream, path.open('xb') as dest:
            while chunk := stream.read(1024**2):
                self.remaining -= len(chunk)
                if self.remaining < 0:
                    raise ValueError('解压文件总量超出上限')
                dest.write(chunk)
        path.chmod(0o755 if executable else 0o644)


def regular_files(archive):
    for member in archive.infolist():
        if member.is_dir():
            continue
        safe_name(member.filename)
        if stat.S_IFMT(member.external_attr >> 16) not in (0, stat.S_IFREG):
            raise ValueError(f'ZIP 含链接或特殊文件 {member.filename!r}')
        yield member


def install_node(output, data, windows):
    if windows:
        prefix = 'node-v22.24.0-win-x64/'
        with zipfile.ZipFile(data) as archive:
            for member in regular_files(archive):
                if member.filename == prefix + 'node.exe':
                    output.write('node.exe', archive.open(member), True)
                elif member.filename == prefix + 'LICENSE':
                    output.write('NODE-LICENSE', archive.open(member))
    else:
        with tarfile.open(fileobj=data, mode='r|xz') as archive:
            for member in archive:
                if not member.isfile():
                    continue
                safe_name(member.name)
                name = member.name.partition('/')[2]
                if name == 'bin/node':
                    output.write('node', archive.extractfile(member), True)
                elif name == 'LICENSE':
                    output.write('NODE-LICENSE', archive.extractfile(member))


def install_python(output, data, windows, library):
    # The Unix interpreter in these builds is statically linked against CPython.
    # Use the executable itself, never the archive's "python3" symlink.
    with tarfile.open(fileobj=data, mode='r|gz') as archive:
        for member in archive:
            if not member.isfile():
                continue
            name = member.name
            parts = safe_name(name).parts
            leaf = parts[-1]
            if name == ('python/python.exe' if windows else 'python/bin/python3.12'):
                output.write(name if windows else 'python/bin/python3', archive.extractfile(member), True)
                continue
            if not (name.startswith((library, 'python/DLLs/')) or name == 'python/LICENSE.txt'
                    or (windows and len(parts) == 2 and leaf.endswith('.dll'))):
                continue
            if {'test', 'tests', 'idlelib', 'tkinter', 'ensurepip', 'turtledemo', 'venv',
                    'site-packages', '__pycache__'}.intersection(parts):
                continue
            if (leaf.startswith(('_test', '_ctypes_test', '_tkinter', 'tcl86', 'tk86'))
                    or leaf.endswith(('.a', '.o', '.pyc', '.pyo'))
                    or any(p.startswith('config-3.12') for p in parts)):
                continue
            output.write(name, archive.extractfile(member))


def install_numpy(output, data, library):
    with zipfile.ZipFile(data) as wheel:
        for member in regular_files(wheel):
            name = member.filename
            parts = PurePosixPath(name).parts
            if parts[0] == 'numpy-2.5.5.dist-info':
                if len(parts) < 2 or parts[1] not in ('licenses', 'LICENSE.txt', 'METADATA', 'WHEEL'):
                    continue
            elif parts[0] in ('numpy', 'numpy.libs'):
                if {'tests', '__pycache__'}.intersection(parts) or name.endswith(
                        ('.pyi', '.pyc', '.a', '.h', '.pxd', '.lib', '.c', '.cpp', '.o')):
                    continue
            else:
                continue
            output.write(library + 'site-packages/' + name, wheel.open(member))


def stage(target, root, offline):
    windows = target.startswith('windows-')
    library = 'python/Lib/' if windows else 'python/lib/python3.12/'
    output = Output(root)
    node, python, numpy = SOURCES[target]
    install_node(output, fetch(*node, offline), windows)
    install_python(output, fetch(*python, offline), windows, library)
    install_numpy(output, fetch(*numpy, offline), library)
    required = [
        'node.exe' if windows else 'node', 'NODE-LICENSE',
        'python/python.exe' if windows else 'python/bin/python3',
        'python/LICENSE.txt' if windows else library + 'LICENSE.txt',
        library + 'site-packages/numpy-2.5.5.dist-info/licenses/LICENSE.txt',
    ]
    for name in required:
        if not (root / name).is_file() or not (root / name).stat().st_size:
            raise ValueError(f'缺少运行文件或许可 {name}')


def main():
    parser = argparse.ArgumentParser(description='准备 MoDesk 便携运行时，默认构建全部三个目标。')
    parser.add_argument('--offline', action='store_true', help='只用已校验的本机缓存')
    parser.add_argument('targets', nargs='*', metavar='TARGET', help=', '.join(SOURCES))
    args = parser.parse_args()
    for target in args.targets:
        if target not in SOURCES:
            parser.error(f'无效的目标平台 {target!r}')
    for path in (BIN, CACHE, OUT):
        path.mkdir(exist_ok=True)
        if path.is_symlink() or path.resolve() != path:
            raise ValueError(f'不能写入链接目录 {path}')
    for target in args.targets or SOURCES:
        destination = OUT / target
        if (destination.is_symlink() or destination.resolve() != destination
                or (destination.exists() and not destination.is_dir())):
            raise ValueError(f'不能写入链接目录 {destination}')
        with tempfile.TemporaryDirectory(dir=CACHE) as directory:
            staged = Path(directory) / target
            stage(target, staged, args.offline)
            backup = Path(directory) / 'previous'
            if destination.exists():
                destination.rename(backup)
            try:
                staged.rename(destination)
            except OSError:
                if backup.exists():
                    backup.rename(destination)
                raise
            print('已生成', destination, flush=True)


if __name__ == '__main__':
    main()
