# GPU 与机器学习实训指南

适用于 MoDesk Compute 的七个进阶工作台。基础课可以单独运行。进阶课中的数据由程序生成或由学员选取，不需要账号和云服务。

[GPU 学习路线预览](compute-route.png) · [星团模拟预览](orbit.png)

## 在本机启动

已使用便携包时，打开「计算实验」即可使用内置环境。以下安装步骤适用于源码版和课堂包。

安装 Node.js 22.18 或以上版本，以及 Python 3.12 和 venv，或使用 uv。源码版先在项目根目录执行 `npm run setup`。学员包已经包含构建好的页面，可省略前端安装。接下来运行以下命令。

```sh
npm run setup:compute
npm start
```

第一条命令在本目录下的 `.venv` 安装 NumPy 并输出硬件检测结果，需要能获取 Python 依赖。已经有 NumPy 的机器也可用环境变量 `DESK_PYTHON` 指定解释器的绝对路径。工作台从启动终端读取配置，修改后重启服务。打开终端显示的地址，端口默认为 4310。课堂只监听 `127.0.0.1`。

- **CPU** 支持五个计算工作台的基本实验和 VideoDesk 的转写前处理。需要在整堂课禁用 CUDA 时，启动前设置 `DESK_CPU_ONLY=1`。Windows PowerShell 用 `$env:DESK_CPU_ONLY='1'`。浏览器的 WebGL 选择与此设置相互独立。
- **CUDA** 使用设备 0，要求可用的 CUDA 驱动和计算能力至少 8.0。启动时探测设备，运行时由驱动编译仓库中的 PTX。课程没有安装系统驱动、PyTorch 或 CUDA Toolkit 的步骤。若驱动无法编译内核，可在页面切回 CPU。
- **浏览器** 图像与视频用 Canvas、WebGL 2 和 WebCodecs。浏览器可选软件渲染器，界面报告的 WebGL 处理不能单独证明在使用 NVIDIA 显卡。视频导出需要 VP8 编码支持，输出无声 WebM。
- **内存** 建议从 1 万条向量和 512 个粒子开始。百万向量实验要保留约 2 GiB 的主机端库和临时空间，CUDA 还需约 2.03 GiB 数据缓冲区及驱动运行空间。即使在 CPU 模式也要检查主机内存。

## 路线一　GPU 与机器学习

| 工作台 | 学员操作 | 如何核对 |
|---|---|---|
| [GPUDesk](../teach-gpudesk/README.md) | 同一设备、同样的数组，切换迭代次数 | 分开报告计算耗时、传输耗时和整卡负载 |
| [VectorDesk](../teach-vectordesk/README.md) | 给合成商品向量加噪声，比较单查和批量检索，导入相似图片 | 区分首位命中率和 CPU / CUDA 一致率，解释批量吞吐与排队时间 |
| [TrainDesk](../teach-traindesk/README.md) | 用相同配置分别训练全量模型和低秩适配器 | 对比可训练参数、损失、混淆矩阵与误分类样本，导出权重 |
| [LLMDesk](../teach-llmdesk/README.md) | 在贪心解码下做 KV 缓存开关实验，再调权重位宽 | 比较输出、投影词元数、缓存与权重空间。INT4 和 INT8 先解包再做 FP32 计算 |

## 路线二　图像与物理模拟

| 工作台 | 学员操作 | 如何核对 |
|---|---|---|
| [VisionDesk](../teach-visiondesk/README.md) | 用色键去除底色，放大检查边缘，再比较插值和单图学习放大 | 导入上节课导出的四类图形分类器，在示例和自己的图形上检查预测 |
| [VideoDesk](../teach-videodesk/README.md) | 分析镜头切换，核对字幕，裁切并转码 | 重新导入导出的 WebM，核对时长、画面、帧数及字幕时间基准 |
| [OrbitDesk](../teach-orbitdesk/README.md) | 改变粒子数或时间步长，播放、暂停和观察轨迹 | 核算相互作用数，比较全体引力的计算时间和积分中的能量漂移 |

每台都提供操作验收。完成记录和收藏沿用首页的导出格式。中间结果留在当前页面，离开前请分别下载需要保留的文件。课堂可将「训练 → 导出 → 导入 → 预测」作为跨工作台作业。

## 可选模型服务

默认使用内置的小型教学模型。它在两组中文短句上学习下一字符预测，适合观察注意力、量化和缓存。真实模型推理和音轨转写需要教师另外配置本机模型服务。课堂不会下载模型，也不会把服务密钥发给浏览器。

| 能力 | 启动前配置 | 本机接口 |
|---|---|---|
| Ollama | `DESK_OLLAMA_MODEL` 指定已安装的模型名 | `127.0.0.1:11434/api/generate` |
| OpenAI 兼容网关 | `DESK_LLM_GATEWAY_PORT`、`DESK_LLM_GATEWAY_MODEL`，可加服务端 `DESK_LLM_GATEWAY_KEY` | `/v1/chat/completions` |
| 本机语音转写 | `DESK_ASR_PORT`、`DESK_ASR_MODEL` | `/v1/audio/transcriptions`，支持 multipart WAV 和 verbose_json |

自定义端口必须在 1024 至 65535 之间，主机固定为 IPv4 回环地址。请确认服务本身只向已授权的本机模型路由。只有主动选择并提交时，才会发送对应输入。视频转写发送选区的 16 kHz 单声道音频，不发送原视频。不要在源码、模型文件、学习记录或浏览器里保存密钥。

## 服务与验证

[Node 调度器](../runtime/compute.mjs) 校验请求来源、设备、工作台和正文大小。一个课堂实例同时运行一个计算进程，最多另有 3 项排队，运行阶段最长 90 秒。单次输入上限 8 MiB，返回上限 16 MiB。任务在[独立 Python 进程](../accelerator/worker.py)中执行。退出时释放 CUDA 上下文。浏览器媒体处理、其他课堂实例和外部服务各自独立。

```sh
npm test
npm run test:compute
DESK_TEST_CUDA=1 npm run test:compute
npm run review:compute
```

浏览器测试需先准备 Chromium，详见[开发说明](../README.md)。默认 Python 套件跳过显卡专用用例。启用 `DESK_TEST_CUDA=1` 后，若驱动不可用会明确失败。本机服务适配器使用临时回环 HTTP 服务测试，不依赖教师的模型、令牌或真实语料。
