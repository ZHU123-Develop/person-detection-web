# 🧑‍💻 YOLO 人体检测 Web 应用

基于 Ultralytics YOLO11 的轻量级人体检测系统，提供简洁的 Web 界面，支持**图片上传、摄像头拍照、批量检测**等多种输入方式，AI 自动标注人体位置。

## ✨ 功能

### 核心功能

| 功能 | 说明 |
|---|---|
| 拖拽/点击上传 | 支持拖拽图片到页面，或点击浏览选择文件 |
| 即时预览 | 选择图片后立即在浏览器中预览 |
| 自动检测 | YOLO11 模型自动检测图像中的人体（Person 类别） |
| 结果标注 | 绿色边框 + 置信度标签叠加在检测图上 |
| 实时统计 | 显示检测数量、推理耗时（毫秒）、置信度阈值 |

### 新增功能

| 功能 | 说明 |
|---|---|
| 📷 **摄像头拍照检测** | 调用浏览器摄像头拍照后直接检测 |
| 📦 **批量上传检测** | 一次拖入多张图片，逐一检测并显示进度 |
| 🎚 **置信度阈值调节** | 滑块调节检测灵敏度（0.1~0.9），实时生效 |
| 📥 **下载检测结果** | 一键下载标注后的图片到本地 |
| 📄 **导出 JSON / CSV** | 将检测框坐标、置信度等数据导出为结构化文件 |
| 📜 **检测历史** | 自动保存检测记录，支持回看，localStorage 持久化 |
| 🌙 **暗黑模式** | 一键切换深色/浅色主题，跟随系统偏好 |
| ⏱ **请求超时 + 重试** | 30 秒超时自动提示，保留原图一键重试 |
| ❌ **取消请求** | 检测过程中可取消正在进行的请求 |

**支持格式：** JPG / PNG / WebP，最大 10 MB

## 快速开始

> **前置条件：** 安装 [Python 3.9+](https://www.python.org/downloads/)

### 使用虚拟环境（推荐）

#### 1. 创建虚拟环境并安装依赖

```powershell
cd person-detection-web
python -m venv venv
.\venv\Scripts\python -m pip install --upgrade pip
.\venv\Scripts\python -m pip install -r requirements.txt
```

首次运行时 YOLO11n 模型会自动下载（约 6 MB），保存在 `~/.config/Ultralytics/` 目录下。

> 项目根目录也提供了预下载的模型文件 `yolo11n.pt`（约 5.4 MB），模型会自动读取该文件，无需额外下载。
>
> **注意：** 该模型文件被 `.gitignore` 忽略，不会提交到 Git 仓库。如果 clone 项目后没有该文件，应用会自动从 Ultralytics 官网下载。

#### 2. 启动服务

```powershell
cd person-detection-web
.\venv\Scripts\python app.py
```

启动后终端会显示：

```
Loading model... (this may take a moment)
Model loaded. Flask running at http://127.0.0.1:5000
```

浏览器打开 **http://localhost:5000** 即可使用。

## 技术栈

| 层 | 技术 | 用途 |
|---|---|---|
| 后端 | Flask 3.1.0 | Web 服务框架，路由与文件上传处理 |
| 推理引擎 | Ultralytics 8.3.76 | YOLO v8/v11 模型推理 |
| 图像处理 | OpenCV 4.10 (headless) | 图片解码、标注绘制 |
| 数值计算 | NumPy 1.x | 张量与矩阵运算 |
| 前端 | 原生 HTML / CSS / JS | 无前端框架依赖 |

## 项目结构

```
person-detection-web/
├── app.py                  # Flask 后端：路由、YOLO 检测管道
├── requirements.txt        # Python 依赖声明
├── yolo11n.pt              # YOLO11 Nano 模型（~5.4 MB，gitignored）
├── .gitignore              # Git 忽略规则
├── README.md               # 项目文档
├── templates/
│   └── index.html          # 前端页面
├── static/
│   ├── style.css           # 页面样式（含暗黑模式）
│   └── script.js           # 前端交互逻辑（所有功能）
├── uploads/                # 运行时：上传的原始图片（gitignored）
├── results/                # 运行时：标注后的结果图片（gitignored）
└── venv/                   # Python 虚拟环境（gitignored）
```

## API 接口

### `GET /`

渲染主页。

### `POST /detect`

上传图片并执行检测。

**请求：**

- `Content-Type`: `multipart/form-data`
- 表单字段 `image`：图片文件（JPG / PNG / WebP，≤ 10 MB）
- 表单字段 `conf`：（可选）置信度阈值，float，默认 0.5

**成功响应 (200)：**

```json
{
  "success": true,
  "person_count": 2,
  "detections": [
    {
      "x": 120,
      "y": 80,
      "w": 64,
      "h": 80,
      "confidence": 0.9523,
      "label": "person"
    }
  ],
  "annotated_image": "/results/detect_a1b2c3d4.jpg",
  "elapsed_ms": 142.5,
  "conf_used": 0.5
}
```

**错误响应：**

```json
{ "success": false, "error": "错误信息" }
```

| 状态码 | 含义 |
|---|---|
| 400 | 未上传图片 / 文件类型不支持 |
| 500 | 检测过程异常 |

### `GET /results/<filename>`

直接返回标注后的结果图片。

## 检测原理

1. 用户上传一张图片（或通过摄像头拍照、批量选择多张），后端使用 OpenCV 将字节流解码为图像
2. YOLO11 模型对图像进行推理，筛选 COCO 数据集中 class 0（Person）类别的目标
3. 在原图上用绿色矩形框和 `Person 0.xx` 标签标注检测结果
4. 标注后的图片保存到 `results/` 目录，检测结果以 JSON 返回前端

## 性能与部署

| 场景 | 说明 |
|---|---|
| 首次检测 | 模型加载到内存，约 10-30 秒 |
| 后续检测 | 模型已缓存，每次推理通常在几十到几百毫秒 |
| GPU 加速 | 系统存在 CUDA GPU 时 YOLO 自动使用 GPU 推理 |
| 生产部署 | Flask 开发服务器为单线程，生产环境建议使用 Gunicorn + Uvicorn |

## 常见问题

**Q: 启动时卡住不动？**
A: 首次运行需要下载 YOLO11 模型 (~6 MB)，请确保网络畅通。模型会缓存在 `~/.config/Ultralytics/` 目录。

**Q: 检测速度很慢？**
A: 检查是否启用了 GPU（CUDA）。可以在 `app.py` 中打印 `model.device` 确认运行设备。CPU 推理也会正常工作，只是速度较慢。

**Q: 支持其他检测任务吗？**
A: 当前模型使用 COCO 数据集，仅检测 "Person" 类别。可替换为自定义 YOLO 模型以支持更多目标类别。
