"""Build and validate one platform-specific MoDesk distribution."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import stat
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

os.chdir(Path(__file__).resolve().parents[1])
from distribution import apps, package, web_files, put, licenses, npm_notices, format_notices

TARGETS = ('linux-amd64', 'windows-amd64', 'darwin-arm64', 'linux-arm64', 'darwin-amd64')
REQUIRED = (
    'classroom.mjs', 'runtime/modesk.mjs', 'runtime/ports.mjs', 'runtime/bridge.js', 'runtime/compute.mjs',
    'runtime/assets.mjs', 'runtime/frame.mjs', 'runtime/tools.mjs', 'accelerator/worker.py', 'accelerator/accelerator.py',
    'accelerator/matmul.py', 'teach-apidesk/server/tool.mjs', 'teach-apidesk/server/response.mjs',
    'teach-datadesk/server/tool.mjs', 'teach-datadesk/server/db-worker.mjs',
    'teach-datadesk/server/db-demo.mjs', 'teach-datadesk/server/db-schema.mjs',
    *(f'teach-{id}desk/engine.py' for id in ('gpu', 'vector', 'train', 'llm', 'orbit', 'video')),
    *('teach-landesk/web/' + file for file in
      ('index.html', 'demo.js', 'advisor.js', 'MoDeskHan.woff2', 'desk.css', 'style.css', 'mark.svg')),
)
PROGRAMS = ['MoDesk', *package['workspaces']]


def digest(path):
    with path.open('rb') as f:
        checksum = hashlib.sha256()
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            checksum.update(chunk)
        return checksum.hexdigest()


def toolchain(target, out):
    system, arch = target.split('-')
    env = dict(os.environ, GOOS=system, GOARCH=arch, CGO_ENABLED='0', GOWORK='off')
    flags = ['go', 'build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w', '-o']
    tools = ['./' + name for name in package['workspaces']]
    suffix = '.exe' if system == 'windows' else ''
    subprocess.run([*flags, str(out) + os.sep, *tools], env=env, check=True)
    subprocess.run([*flags, str(out / ('MoDesk' + suffix)), './cmd/modesk'], env=env, check=True)
    notices = npm_notices()
    goroot = subprocess.check_output(['go', 'env', 'GOROOT'], env=env, text=True).strip()
    notices['Go'] = licenses(Path(goroot))
    template = '{{if .Module}}{{if not .Module.Main}}{{.Module.Path}} {{.Module.Version}} {{.Module.Dir}}{{end}}{{end}}'
    mods = subprocess.check_output(['go', 'list', '-deps', '-f', template, *tools, './cmd/modesk'],
                                   env=env, text=True)
    for line in set(mods.splitlines()) - {''}:
        name, version, path = line.split(' ', 2)
        notices[name + ' ' + version] = licenses(Path(path))
    return format_notices(notices)


def runtime_names(windows):
    return ('node.exe' if windows else 'node', 'NODE-LICENSE',
            'python/python.exe' if windows else 'python/bin/python3')


def runtime_files(folder, windows):
    if folder.is_symlink() or not folder.is_dir():
        raise SystemExit(f'运行时目录无效 {folder}')
    for name in runtime_names(windows):
        if not (folder / name).is_file():
            raise SystemExit('缺少运行时 ' + name)
    if not list(folder.glob('python/**/site-packages/numpy/__init__.py')):
        raise SystemExit('缺少 NumPy')
    for path in sorted(folder.rglob('*')):
        rel = path.relative_to(folder)
        if (path.is_symlink() or rel.parts[0] not in {*runtime_names(windows)[:2], 'python'}
                or any(part.startswith(('.git', '.env')) or part in {'__pycache__','node_modules'}
                       for part in rel.parts) or path.suffix in {'.pyc', '.key', '.pem'}):
            raise SystemExit(f'不支持的运行时文件 {path}')
        if path.is_file():
            yield 'runtime/' + rel.as_posix(), path


def startup(target, portable):
    windows = target.startswith('windows')
    node = ('runtime\\node.exe' if windows else './runtime/node') if portable else 'node'
    ext = '.cmd' if windows else '.command' if target.startswith('darwin') else '.sh'
    launcher = 'bin\\MoDesk.exe' if windows else './bin/MoDesk'
    commands = {'start': launcher, 'doctor': launcher + ' -doctor', 'offline': node + ' classroom.mjs', 'classroom': node + ' classroom.mjs'}
    for name, command in commands.items():
        if windows:
            script = '@echo off\r\ncd /d "%~dp0" || exit /b 1\r\n' + command + '\r\n'
            script += 'pause\r\n' if name == 'doctor' else 'if errorlevel 1 pause\r\n'
        else:
            script = '#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nexec ' + command + '\n'
        yield name + ext, script.encode()
    intro = '已内置 Node.js、Python 与 NumPy。' if portable else '请安装 Node.js 22.18+，计算任务还需要 Python 与 NumPy。'
    guide = f"""MoDesk {package['version']} · {target}

完整解压到本地，运行 start{ext}。{intro}
默认地址 http://127.0.0.1:4310/ ，如有端口冲突请使用终端显示的地址。按 Ctrl+C 退出。
仅使用离线工具时可运行 offline{ext}，不要同时打开两个入口。
启动异常时运行 doctor{ext} 检查程序和端口。请勿转发到公网。

开发连接按需启动本机工具。仅使用有权限的资源，退出前保存工作。
联查页的接口、数据库和终端可逐栏切到本机服务。CacheDesk、QueueDesk 提供只读连接。
「运维与协作」提供 Kubernetes、Loki、本机模型排障、组合共享、本地扩展与会话记录。
请勿把配置名和共享组合名当作私密信息。解锁口令不会保存，遗失后无法找回。
计算任务默认可选 CPU。CUDA 需要兼容显卡及驱动，外部模型和转写服务需自行配置。
组合和偏好设置保存在当前浏览器，请定期导出。
项目文档 https://github.com/moyuan-teach/teach-modesk
"""
    yield 'README.txt', guide.encode('utf-8-sig')


def verify(path):
    expected = Path(str(path) + '.sha256').read_text(encoding='utf-8').strip()
    if digest(path) + '  ' + path.name != expected:
        raise SystemExit('文件未通过 SHA-256 校验')
    with ZipFile(path) as archive:
        info = json.loads(archive.read('MoDesk/manifest.json'))
        target = info['target']
        if target not in TARGETS:
            raise SystemExit('平台名称无效')
        windows = target.startswith('windows')
        suffix = '.exe' if windows else ''
        required = {'MoDesk/' + file for file in REQUIRED}
        binaries = {'MoDesk/bin/' + program + suffix for program in PROGRAMS}
        required.update(binaries)
        required.update('MoDesk/' + name for name, _ in startup(target, info['portable']))
        required.update('MoDesk/' + file for file in ['THIRD-PARTY-NOTICES.txt','teach-landesk/web/workspace.js'])
        required.update('MoDesk/' + (app / 'dist/index.html').as_posix() for app in apps if app.name != 'teach-landesk')
        if info['portable']:
            required.update('MoDesk/runtime/' + file for file in runtime_names(windows))
        names = set(archive.namelist())
        if not required.issubset(names) or len(names) != len(archive.infolist()):
            raise SystemExit(f'缺少必需文件或文件重名 {required - names}')
        for file in archive.infolist():
            name = file.filename
            if (not name.startswith('MoDesk/') or '\\' in name or ':' in name
                    or any(part in ('', '.', '..', 'node_modules', '.git') or part.startswith('.env')
                           for part in name.split('/')) or not stat.S_ISREG(file.external_attr >> 16)):
                raise SystemExit('异常条目 ' + name)
            if name in binaries:
                with archive.open(file) as binary:
                    magic = {'windows': b'MZ', 'darwin': b'\xcf\xfa\xed\xfe', 'linux': b'\x7fELF'}
                    if not binary.read(4).startswith(magic[target.split('-')[0]]) or not (file.external_attr >> 16 & 0o111):
                        raise SystemExit('程序格式无效 ' + name)
        broken = archive.testzip()
        if broken:
            raise SystemExit('文件损坏 ' + broken)
        print(f'{path}  {path.stat().st_size/1024**2:.1f} MiB  {len(names)} files  {expected.split()[0]}')


def build(target, runtime, output):
    windows = target.startswith('windows')
    version = package['version']
    output = output or Path('release') / f'MoDesk-{version}-{target}.zip'
    if output.suffix != '.zip':
        raise SystemExit('输出文件名应以 .zip 结束')
    for dest in (output, Path(str(output) + '.sha256')):
        if dest.is_symlink() or (dest.exists() and not dest.is_file()):
            raise SystemExit(f'请指定常规文件 {dest}')
    output.parent.mkdir(parents=True, exist_ok=True)
    files = [*map(Path, REQUIRED), *(file for app in apps for file in web_files(app))]
    if runtime:
        check = runpy.run_path('scripts/check-runtime.py')
        if target not in check['DIGESTS']:
            raise SystemExit('此平台暂不支持内置运行时')
        check['verify'](target, runtime)
    bundled = list(runtime_files(runtime, windows)) if runtime else []
    with TemporaryDirectory(dir=output.parent) as tmp:
        work = Path(tmp)
        programs = work / 'bin'
        programs.mkdir()
        notices = toolchain(target, programs)
        path = work / output.name
        with ZipFile(path, 'w') as archive:
            def add(name, data, executable=False):
                put(archive, 'MoDesk/' + name, data, executable)
            for file in sorted(files):
                if file.is_symlink() or not file.is_file() or not file.resolve().is_relative_to(Path.cwd()):
                    raise SystemExit(f'缺少文件或路径异常 {file}')
                add(file.as_posix(), file.read_bytes())
            for file in sorted(programs.iterdir()):
                add('bin/' + file.name, file.read_bytes(), True)
            for name, file in bundled:
                add(name, file.read_bytes(), file.stat().st_mode & 0o111 or name.endswith('/python3') or name == 'runtime/node')
            for name, data in startup(target, bool(runtime)):
                add(name, data, not name.endswith('.txt'))
            add('THIRD-PARTY-NOTICES.txt', notices)
            add('manifest.json', json.dumps({'name':'MoDesk', 'version':version, 'target':target,
                                             'portable':bool(runtime)}, indent=2).encode())
        check = Path(str(path) + '.sha256')
        check.write_text(digest(path) + '  ' + path.name + '\n', encoding='utf-8')
        verify(path)
        path.replace(output)
        check.replace(Path(str(output) + '.sha256'))
        print('已生成', output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=TARGETS)
    parser.add_argument('--runtime', type=Path)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--verify', type=Path)
    args = parser.parse_args()
    if args.verify:
        verify(args.verify)
    elif args.target:
        build(args.target, args.runtime, args.output)
    else:
        parser.error('请提供 --target 或 --verify')
