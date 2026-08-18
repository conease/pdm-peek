# pdm-peek

[简体中文](#简体中文) · [繁體中文](#繁體中文) · [English](#english)

---

## 简体中文

一个把 PowerDesigner 导出的 `.pdm` 文件直接拖进浏览器就能看的小工具。后端拿到文件后用 `lxml` 解析 XML，把表、字段、主外键关系、索引抽出来；前端用 React Flow 画 ER 图，点击任意表都能立刻看到列定义和关联关系。

不上传到任何远端服务器，文件解析后只存在后端进程内存里，重启服务就清掉。适合本地临时看一下 PDM，或者给团队演示数据模型时用。

### 主要功能

- 拖拽上传 `.pdm` 文件，支持 PowerDesigner 12/15/16/17 导出的版本
- 左侧模型树浏览所有表，支持按表名搜索
- 中间区域可在「ER 图」和「表列表」两种视图之间切换
- ER 图用 React Flow 渲染，表节点之间画外键连线
- 右侧详情面板展示字段列表（代码 / 名称 / 类型 / 非空）、索引、外键被引用关系
- 左右两侧栏可折叠、可拖拽调整宽度
- 内置一份电商示例模型，不用上传文件也能预览效果

### 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | React 18、TypeScript 5、Vite 5、Ant Design 5、@xyflow/react |
| 后端 | Python 3.10+、FastAPI 0.115、uvicorn、lxml、Pydantic v2 |
| 通信 | REST + JSON，前端开发期由 Vite 代理 `/api` 到后端 |

### 项目结构

```
pdm-viewer/
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI 入口
│   │   ├── pdm_parser.py    # PDM XML 解析
│   │   ├── schemas.py       # Pydantic 模型
│   │   ├── storage.py       # 内存存储
│   │   └── routers/pdm.py   # API 路由
│   ├── sample.pdm           # 示例文件
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── App.tsx
    │   ├── api/              # 接口封装
    │   ├── components/       # Header / ModelTree / ERDiagram / Inspector / UploadZone
    │   └── types/
    ├── index.html
    ├── package.json
    └── vite.config.ts
```

### 本地开发

需要本机已安装 Node.js 18+ 和 Python 3.10+。

1. 启动后端（监听 8000 端口）：

   ```bash
   cd backend
   python -m venv venv
   source venv/bin/activate          # Windows 用 venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload
   ```

2. 另开一个终端启动前端（监听 5173 端口）：

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

3. 浏览器打开 `http://localhost:5173/`，点「加载示例数据」即可看到效果，也可以直接拖入自己的 `.pdm` 文件。

### 生产部署

推荐使用仓库根目录自带的 docker-compose 编排（方案 A：前后端两个容器）。前端容器里 nginx 托管静态文件，并把 `/api`、`/docs`、`/openapi.json` 反代到后端容器，对外只开一个端口。

```bash
# 在项目根目录执行（一次性完成前后端构建 + 启动）
docker compose up -d --build
```

启动完成后访问 `http://localhost:8080/` 即可。查看日志、停止、重启：

```bash
docker compose logs -f      # 查看实时日志
docker compose down         # 停止并删除容器
docker compose restart      # 重启服务
```

如果不想用 compose，也可以手动分开部署：前端构建产物交给 Nginx，后端用 uvicorn 跑在 8000 端口，Nginx 中把 `/api/` 转发到 8000，其余路径指向 `frontend/dist`。

```bash
# 不使用 compose 时的手动构建参考
cd frontend && npm run build      # 产物在 frontend/dist
cd ../backend && uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### 容器编排说明（docker-compose）

- **backend**：基于 `python:3.10-slim`，内部监听 8000，只在 compose 内部网络暴露，默认不映射到宿主机；如需直接访问 Swagger 文档，可在 `docker-compose.yml` 中把 `ports: "8000:8000"` 的注释打开。
- **frontend**：两阶段构建，阶段 1 用 `node:20-alpine` 跑 `npm ci && npm run build`，阶段 2 用 `nginx:1.27-alpine` 托管 dist 并配置反代，宿主机 8080 映射到容器 80。
- 构建时默认已启用国内 npm/pip 镜像加速（Dockerfile 中配置，如不需要可删除对应行）。
- nginx 已把上传大小调到 52MB，并预留了 120s 读写超时，与后端 50MB PDM 文件上限匹配。

### API 一览

所有接口前缀 `/api/v1`，返回 JSON。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/pdm/upload` | 上传 `.pdm` 文件，返回 model_id |
| GET | `/models/{model_id}` | 模型概览 |
| GET | `/models/{model_id}/tables` | 表列表 |
| GET | `/tables/{table_id}` | 单表详情（含字段、索引、外键） |
| GET | `/models/{model_id}/graph` | ER 图数据（nodes + edges） |
| GET | `/pdm/sample` | 示例 PDM 文件原文 |

### 限制

- 文件大小上限 50MB
- 数据仅在内存中，服务重启即丢失
- 不支持 PDM 里的物理视图、存储过程、触发器，只解析表结构

---

## 繁體中文

把 PowerDesigner 匯出的 `.pdm` 檔案直接拖進瀏覽器就能檢視的小工具。後端收到檔案後以 `lxml` 解析 XML，把資料表、欄位、主外鍵關聯、索引抽出來；前端用 React Flow 繪製 ER 圖，點任一資料表都能立刻看到欄位定義與關聯。

檔案不會上傳到任何遠端伺服器，解析後只留在後端行程的記憶體裡，重啟服務即清空。適合本機臨時看一下 PDM，或在團隊內部展示資料模型時使用。

### 主要功能

- 拖拉上傳 `.pdm` 檔案，支援 PowerDesigner 12/15/16/17 匯出的版本
- 左側模型樹瀏覽所有資料表，可依資料表名稱搜尋
- 中間區域可在「ER 圖」與「資料表清單」兩種檢視之間切換
- ER 圖以 React Flow 呈現，資料表節點之間繪製外鍵連線
- 右側詳情面板顯示欄位清單（代碼 / 名稱 / 型別 / 非空）、索引、被參考的外鍵關聯
- 左右兩側欄可收合、可拖曳調整寬度
- 內附一份電商範例模型，不上傳檔案也能預覽效果

### 技術棧

| 層 | 技術 |
| --- | --- |
| 前端 | React 18、TypeScript 5、Vite 5、Ant Design 5、@xyflow/react |
| 後端 | Python 3.10+、FastAPI 0.115、uvicorn、lxml、Pydantic v2 |
| 通訊 | REST + JSON，前端開發期由 Vite 將 `/api` 代理到後端 |

### 專案結構

```
pdm-viewer/
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI 入口
│   │   ├── pdm_parser.py    # PDM XML 解析
│   │   ├── schemas.py       # Pydantic 模型
│   │   ├── storage.py       # 記憶體儲存
│   │   └── routers/pdm.py   # API 路由
│   ├── sample.pdm           # 範例檔案
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── App.tsx
    │   ├── api/              # API 封裝
    │   ├── components/       # Header / ModelTree / ERDiagram / Inspector / UploadZone
    │   └── types/
    ├── index.html
    ├── package.json
    └── vite.config.ts
```

### 本機開發

本機需先安裝 Node.js 18+ 與 Python 3.10+。

1. 啟動後端（監聽 8000 埠）：

   ```bash
   cd backend
   python -m venv venv
   source venv/bin/activate          # Windows 請用 venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload
   ```

2. 另開一個終端啟動前端（監聽 5173 埠）：

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

3. 瀏覽器開啟 `http://localhost:5173/`，按「載入範例資料」即可看到效果，也可以直接拖入自己的 `.pdm` 檔案。

### 正式部署

推薦使用倉庫根目錄附帶的 docker-compose 編排（方案 A：前後端兩個容器）。前端容器以 nginx 代管靜態檔案，並把 `/api`、`/docs`、`/openapi.json` 反向代理到後端容器，對外只開一個連接埠。

```bash
# 在專案根目錄執行（一次完成前後端建置 + 啟動）
docker compose up -d --build
```

啟動完成後開啟 `http://localhost:8080/` 即可使用。查看日誌、停止、重啟：

```bash
docker compose logs -f      # 查看即時日誌
docker compose down         # 停止並移除容器
docker compose restart      # 重啟服務
```

若不想使用 compose，也可手動分開部署：前端建置產物交給 Nginx，後端以 uvicorn 跑在 8000 埠，Nginx 把 `/api/` 轉送到 8000，其餘路徑指向 `frontend/dist`。

```bash
# 不使用 compose 時的手動建置參考
cd frontend && npm run build      # 產出在 frontend/dist
cd ../backend && uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### 容器編排說明（docker-compose）

- **backend**：基於 `python:3.10-slim`，內部監聽 8000，僅在 compose 內部網路暴露，預設不對應到宿主机；若需直接存取 Swagger 文檔，可在 `docker-compose.yml` 中把 `ports: "8000:8000"` 的註解打開。
- **frontend**：兩階段建置，階段 1 用 `node:20-alpine` 執行 `npm ci && npm run build`，階段 2 用 `nginx:1.27-alpine` 代管 dist 並設定反向代理，宿主机 8080 對應到容器 80。
- 建置預設啟用國內 npm/pip 映像加速（寫在 Dockerfile 中，如不需要可刪除對應列）。
- nginx 已把上傳大小調到 52MB，並預留 120 秒讀寫超時，與後端 50MB PDM 檔案上限匹配。

### API 總覽

所有介面前綴 `/api/v1`，回傳 JSON。

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| POST | `/pdm/upload` | 上傳 `.pdm` 檔案，回傳 model_id |
| GET | `/models/{model_id}` | 模型概覽 |
| GET | `/models/{model_id}/tables` | 資料表清單 |
| GET | `/tables/{table_id}` | 單一資料表詳情（含欄位、索引、外鍵） |
| GET | `/models/{model_id}/graph` | ER 圖資料（nodes + edges） |
| GET | `/pdm/sample` | 範例 PDM 檔案原文 |

### 限制

- 檔案大小上限 50MB
- 資料僅存在記憶體，服務重啟即消失
- 不支援 PDM 內的實體檢視、預存程序、觸發程序，只解析資料表結構

---

## English

A small tool for viewing PowerDesigner `.pdm` files in the browser without installing anything. The backend parses the XML with `lxml` and pulls out tables, columns, primary/foreign keys, and indexes; the frontend renders an ER diagram with React Flow, and clicking any table shows its column definitions and relationships inline.

Nothing is uploaded to a remote server. Parsed models live in the backend process memory and disappear on restart. Useful for quickly inspecting a PDM locally or walking a team through a data model.

### Features

- Drag-and-drop upload of `.pdm` files exported by PowerDesigner 12 / 15 / 16 / 17
- Model tree on the left with table-name search
- Center area toggles between an ER diagram view and a table-list view
- ER diagram rendered with React Flow, with edges drawn for foreign keys
- Right-hand inspector shows columns (code / name / type / not-null), indexes, and incoming foreign-key references
- Both side panels are collapsible and drag-resizable
- Ships with a sample e-commerce model so you can try it without a file

### Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript 5, Vite 5, Ant Design 5, @xyflow/react |
| Backend | Python 3.10+, FastAPI 0.115, uvicorn, lxml, Pydantic v2 |
| Communication | REST + JSON; Vite proxies `/api` to the backend in development |

### Project layout

```
pdm-viewer/
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI entry
│   │   ├── pdm_parser.py    # PDM XML parsing
│   │   ├── schemas.py       # Pydantic models
│   │   ├── storage.py       # In-memory store
│   │   └── routers/pdm.py   # API routes
│   ├── sample.pdm           # Sample file
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── App.tsx
    │   ├── api/              # API wrappers
    │   ├── components/       # Header / ModelTree / ERDiagram / Inspector / UploadZone
    │   └── types/
    ├── index.html
    ├── package.json
    └── vite.config.ts
```

### Local development

Requires Node.js 18+ and Python 3.10+ on your machine.

1. Start the backend (port 8000):

   ```bash
   cd backend
   python -m venv venv
   source venv/bin/activate          # on Windows: venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload
   ```

2. In another terminal, start the frontend (port 5173):

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

3. Open `http://localhost:5173/` in your browser. Click "Load sample data" to see it in action, or drop in your own `.pdm` file.

### Production deployment

The repo ships with a docker-compose setup (Option A: separate frontend and backend containers). The frontend container serves the built site via nginx and proxies `/api`, `/docs` and `/openapi.json` to the backend — a single host port is all you need.

```bash
# From the project root: builds both images and starts them in the background
docker compose up -d --build
```

Once up, open `http://localhost:8080/` in your browser. Useful commands:

```bash
docker compose logs -f      # tail logs
docker compose down         # stop and remove containers
docker compose restart      # restart services
```

If you prefer not to use compose, you can deploy manually: build the frontend and point Nginx at `frontend/dist`, run the backend with uvicorn on port 8000, and forward `/api/` to it.

```bash
# Manual build reference (no compose)
cd frontend && npm run build      # output in frontend/dist
cd ../backend && uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### Compose details

- **backend**: based on `python:3.10-slim`, listens on internal port 8000 and is only reachable inside the compose network by default. Uncomment `ports: "8000:8000"` in `docker-compose.yml` if you want to reach the Swagger UI directly from the host.
- **frontend**: multi-stage build — Stage 1 uses `node:20-alpine` to run `npm ci && npm run build`, Stage 2 uses `nginx:1.27-alpine` to serve `dist` and handle reverse proxying. Host port 8080 maps to container port 80.
- Chinese mirrors for npm and pip are configured in the Dockerfiles by default; remove the relevant lines if you're in a different network region.
- nginx sets a 52MB client body size and 120s read/write timeouts, matching the 50MB PDM upload limit on the backend.

### API reference

All routes are prefixed with `/api/v1` and return JSON.

| Method | Path | Description |
| --- | --- | --- |
| POST | `/pdm/upload` | Upload a `.pdm` file; returns model_id |
| GET | `/models/{model_id}` | Model overview |
| GET | `/models/{model_id}/tables` | Table list |
| GET | `/tables/{table_id}` | Table detail (columns, indexes, foreign keys) |
| GET | `/models/{model_id}/graph` | ER graph data (nodes + edges) |
| GET | `/pdm/sample` | Raw sample PDM file |

### Limitations

- File size capped at 50MB
- Models live in memory only and are lost on service restart
- Physical views, stored procedures, and triggers in the PDM are ignored; only table structure is parsed
