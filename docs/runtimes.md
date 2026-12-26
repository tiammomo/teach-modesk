# MoDesk 便携运行时

便携包内置 Node.js 与独立的 Python、NumPy 计算环境。发布维护者在仓库根目录准备这些文件。学员使用已打包的版本时无需再运行这里的脚本。

## 准备

准备机需要 Python 3.10 或更高版本和支持 HTTPS 的 curl。以下示例用 `python3`，Windows 可替换成 `py -3`。不需要安装 npm 或 pip 依赖。

```sh
python3 scripts/prepare-runtimes.py
python3 scripts/check-runtime.py --files-only linux-amd64 windows-amd64 darwin-arm64
```

首次运行从上游下载九个归档。若只制作一个平台，可在准备命令末尾追加对应名称。已有完整缓存时，可以断网重建。

```sh
python3 scripts/prepare-runtimes.py --offline linux-amd64
```

脚本在 `bin/runtime-cache/` 保留下载归档，将每个平台的运行文件写入 `bin/runtimes/<target>/`。这些路径已由 Git 忽略。每次成功重建会替换对应平台目录，请将个人文件保存在其他位置。打包时仅拷贝目标目录内容，保留所有许可文件和 Unix 可执行权限。

| 目标 | Node | Python |
| --- | --- | --- |
| `linux-amd64` | `node` | `python/bin/python3` |
| `windows-amd64` | `node.exe` | `python/python.exe` |
| `darwin-arm64` | `node` | `python/bin/python3` |

## 验证

在对应目标系统的仓库中运行下列命令。

```sh
python3 scripts/check-runtime.py
```

脚本先校验整棵运行时目录的文件名和内容，再启动指定目录中的 Node.js 及 Python，核对版本并通过 `accelerator/worker.py` 运行六项 CPU 测试。视频测试在回环地址上模拟转写服务，发送 0.1 秒静音样本。语言模型测试使用内置语料。测试不要求显卡、模型服务或外部接口密钥。

交叉制作时，`--files-only` 可在同一准备机检查多平台文件。它不会运行目标程序，发布前仍应在相应系统完成启动测试。运行计算任务时请保留 Python 的 `-I -B` 参数，隔离用户环境并避免生成缓存。

## 来源和许可

| 组件 | 归档与来源 | 运行目录内的许可 |
| --- | --- | --- |
| Node.js 22.24.0 | [Node.js 官方发布校验表](https://nodejs.org/dist/v22.24.0/SHASUMS256.txt) 中的 Linux x64、Windows x64、macOS arm64 归档 | `NODE-LICENSE`，含内置依赖声明 |
| CPython 3.12.16 | [Astral python-build-standalone 20261201 校验表](https://releases.astral.sh/github/python-build-standalone/releases/download/20261201/SHA256SUMS) 对应的 `install_only_stripped` 构建 | Windows 的 `python/LICENSE.txt`，Linux 和 macOS 的 `python/lib/python3.12/LICENSE.txt` |
| NumPy 2.5.5 | [PyPI 发布元数据](https://pypi.org/pypi/numpy/2.5.5/json) 中 CPython 3.12 对应的 manylinux x86_64、win_amd64 和 macOS 11 arm64 wheel | Python 标准库下的 `site-packages/numpy-2.5.5.dist-info/licenses/`，含随 wheel 分发的依赖许可 |

[准备脚本](../scripts/prepare-runtimes.py) 固定下载地址和 SHA-256。缓存命中时重新校验，只从已校验的内容中写入所需普通文件。脚本拒绝越界路径，限制下载和解压体积，跳过 TAR 链接并拒绝 ZIP 特殊文件。运行包省略 npm、pip、编译工具、示例测试和字节码缓存。

更新依赖时，从上游校验表逐一复核下载地址和摘要，再核对文件与许可变动。[验证脚本](../scripts/check-runtime.py) 按相对路径的 POSIX 字典序，对每个文件依次拼接 UTF-8 路径、一个零字节和文件 SHA-256 的 32 个原始字节，计算整体 SHA-256。复核产物后同步更新脚本中的目标摘要、版本断言和本页记录。
