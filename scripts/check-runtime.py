"""Verify the entire portable runtime tree, then exercise its local CPU engines."""
import argparse
import base64
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
from threading import Thread

ROOT = Path(__file__).resolve().parents[1]
RUNTIMES = ROOT / 'bin' / 'runtimes'
# SHA-256 over sorted relative POSIX paths, NUL separators and binary file digests.
DIGESTS = {
    'linux-amd64': '594e48ca0e4c75d82f6ab44f7b733daaf8e53b54404c1a76155dadf426eb0b60',
    'windows-amd64': 'a5f6f6060367b3af8c41891bfd1807954788884d56a9be0120444c2ce256fddd',
    'darwin-arm64': '2b841e3a37fee2a83ab2b326f45bf4bc5a562a890a813077c8310410bb2dc0b3',
}


def verify(target, root=None):
    if target not in DIGESTS:
        raise ValueError(f'未知运行平台 {target}')
    root = RUNTIMES / target if root is None else Path(os.path.abspath(root))
    if not root.is_dir() or root.resolve() != root:
        raise ValueError(f'缺少运行时或路径含链接 {root}')
    tree = sha256()
    for file in sorted(root.rglob('*'), key=lambda x: x.as_posix()):
        if file.is_symlink() or getattr(file, 'is_junction', lambda: False)():
            raise ValueError(f'运行时含链接 {file}')
        if file.is_dir():
            continue
        if not file.is_file():
            raise ValueError(f'运行时含特殊文件 {file}')
        digest = sha256()
        with file.open('rb') as stream:
            while chunk := stream.read(1024**2):
                digest.update(chunk)
        tree.update(file.relative_to(root).as_posix().encode() + b'\0' + digest.digest())
    if tree.hexdigest() != DIGESTS[target]:
        raise ValueError(f'{target} 文件清单校验失败，实际摘要 {tree.hexdigest()}')
    print(target, '文件校验通过', flush=True)


class SpeechFixture(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get('Content-Length', '0'))
        if self.path != '/v1/audio/transcriptions' or not 0 < length < 8192:
            return self.send_error(400)
        if b'RIFF' not in self.rfile.read(length):
            return self.send_error(400)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"text":"CPU fixture"}')


def exercise(target):
    root = RUNTIMES / target
    windows = target == 'windows-amd64'
    node = root / ('node.exe' if windows else 'node')
    python = root / ('python/python.exe' if windows else 'python/bin/python3')
    env = {k: os.environ[k] for k in ('SYSTEMROOT', 'WINDIR', 'TMPDIR', 'TEMP', 'TMP') if k in os.environ}
    env.update(DESK_CPU_ONLY='1', DESK_DEBUG='1', OPENBLAS_NUM_THREADS='1')
    version = subprocess.check_output([node, '--version'], env=env, timeout=30).strip()
    if version != b'v22.24.0':
        raise ValueError(f'Node 版本不匹配 {version!r}')
    print('Node', version.decode(), flush=True)

    def request(*args, data=None):
        command = [python, '-I', '-B', ROOT / 'accelerator/worker.py', *args]
        result = subprocess.run(command, env=env, input=json.dumps(data).encode(),
                                capture_output=True, timeout=60)
        if result.returncode:
            raise RuntimeError(result.stderr[-1500:].decode(errors='replace'))
        return json.loads(result.stdout)

    status = request('--status')
    if status != {'python': '3.12.16', 'numpy': '2.5.5', 'cuda': False}:
        raise ValueError(f'计算运行时不匹配 {status}')
    print(status, flush=True)
    jobs = {
        'gpu': {}, 'vector': {'rows': 10000}, 'orbit': {'count': 256}, 'train': {}, 'llm': {},
        'video': {'pcm': base64.b64encode(bytes(3200)).decode()},
    }
    with HTTPServer(('127.0.0.1', 0), SpeechFixture) as fixture:
        Thread(target=fixture.serve_forever, daemon=True).start()
        env.update(DESK_ASR_MODEL='fixture', DESK_ASR_PORT=str(fixture.server_port))
        try:
            for name, params in jobs.items():
                response = request(data={'id': name, 'params': params, 'device': 'cpu'})
                if not response.get('result'):
                    raise RuntimeError(f'{name} 失败 {response}')
                if name == 'video' and response['result']['entries'][0]['lines'] != ['CPU fixture']:
                    raise RuntimeError('模拟字幕结果错误')
                print(name, 'CPU', response['engineMs'], 'ms', flush=True)
        finally:
            fixture.shutdown()


def main():
    parser = argparse.ArgumentParser(description='校验本平台的文件并运行 CPU 测试。')
    parser.add_argument('--files-only', nargs='+', choices=DIGESTS, help='只核验指定平台的文件内容')
    args = parser.parse_args()
    if args.files_only:
        for target in args.files_only:
            verify(target)
        return
    system = {'win32': 'windows'}.get(sys.platform, sys.platform)
    machine = platform.machine().lower()
    arch = {'x86_64': 'amd64', 'aarch64': 'arm64'}.get(machine, machine)
    target = f'{system}-{arch}'
    if target not in DIGESTS:
        parser.error(f'此平台仅支持 --files-only 检查 {target}')
    verify(target)
    exercise(target)


if __name__ == '__main__':
    main()
