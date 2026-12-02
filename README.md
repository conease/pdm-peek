# pdm-peek

[简体中文](#简体中文) · [繁體中文](#繁體中文) · [English](#english) · [更新日志 / Changelog](CHANGELOG.md)

---

## 简体中文

pdm-peek 是一个可自托管的 PowerDesigner `.pdm` 浏览与编辑工具。把 XML 格式的 PDM 拖入浏览器，即可查看 ER 图、搜索表和字段、修改表结构与外键，并下载编辑后的模型。

文件上传到你部署的 FastAPI 后端进行解析；本地部署时，处理发生在本机。解析后的模型保存在进程内存中，重启后清空；解析异常或结果为零张表时，原始上传文件可能写入后端的 `debug_uploads/` 目录。最近一次成功保存的编辑草稿可在同一浏览器中恢复。

### 主要功能

- 拖拽上传 `.pdm` 文件，支持 PowerDesigner 12/15/16/17 导出的版本
- **解析能力增强**：支持"根 Model 直接挂表"和"多层 `Package` 嵌套组织"两种典型 PDM 结构（大型复杂 PDM 的表常常分散在多个子包下，都能被递归扫描到并正确去重）
- 左侧模型树浏览所有表，支持**搜索筛选** — 按表名/代码、字段名/代码、注释全文搜，命中结果会带"表 / 字段"标签区分来源
- **模块浏览**：保留 Package 层级及模块路径；点击模块后，表列表、搜索和 ER 图按模块及子模块筛选。支持根目录表、空模块与同名模块；ER 图可选择显示直接跨模块关联，并以虚线标识外部表。
- 中间区域可在「ER 图」和「表列表」两种视图之间切换
- ER 图使用 React Flow 渲染，支持多种布局（横向层次 LR、纵向层次 TB、环形、网格）、适配视图、重新应用布局、节点悬停高亮关联关系
- 右侧详情面板展示字段列表（代码 / 名称 / 类型 / 非空 ✔️）、索引、主键、外键与被引用关系
- **Notes 与图上便签**：表／字段的 Description、Annotation 在右侧「备注」页阅读；独立便签支持摘要、全文、模块与来源图筛选，以及明确关联表的定位。正文按需加载，RTF 转换为保留段落的纯文本。
- **DDL 生成**：支持 MySQL / PostgreSQL / Oracle / SQL Server / SQLite 五种方言预览，可复制单表 DDL，或在顶部「导出…」下拉菜单中选择「导出 DDL」，按当前方言下载全库 `.sql` 文件
- **范围导出**：Excel、CSV（ZIP）、Markdown、JSON 和 SQL 均支持整库、模块、单表与多选表，提供数量预览、外键策略和 SQL DROP 开关。操作方式见下方说明。
- 左右两侧栏可折叠、可拖拽调整宽度；按钮 z-index 置顶避免与拖拽手柄冲突
- 内置一份电商示例模型（点击"加载示例数据"，无需上传即可预览）

### 在浏览器编辑 PDM

1. 上传最大 50 MiB 的 XML PDM，或点击「加载示例数据」试用。首页的「继续上次编辑」会重新打开最近一次保存的草稿，并显示文件名和保存时间。草稿存放在当前浏览器、当前站点的 IndexedDB 中，服务重启后仍可恢复。
2. 选中表，在右侧「结构」页直接编辑字段代码、名称、完整类型、非空和注释，也可以增删字段、调整复合主键顺序。点表名旁的「维护」可修改表名、代码、注释，或单独填写字段长度、数值精度和小数位。两个入口共用待应用的修改，翻页或关闭「维护」窗口后可接着编辑。
3. 点击「应用」整批校验并保存。校验失败时可按提示修正字段再提交。「撤销修改」恢复到上次应用的版本。带着待应用的修改切换到另一张表时，可选择「应用并继续」「放弃修改」或「留在当前表」。
4. 在模块栏点击「新建表」，选择根目录或已有模块。该位置有一张物理图时会自动选中，有多张时需指定一张。维护外键时先选中子表，再点「编辑外键」，选择父表和父键，按父键顺序逐列匹配子列。父子表均在所选物理图上时，编辑器可写入关系线。
5. 删除表或字段、更改被引用的键或解除字段与域的绑定时，先查看连带影响，再确认应用。遇到无法处理的扩展引用时，编辑器会指出来源并停止本次修改。
6. 要带走已应用的版本，打开顶部「导出…」旁的下拉箭头，选择「导出 PDM」。下载的是整份模型，默认文件名为 `原文件名-edited.pdm`。未编辑时，下载内容与原文件逐字节相同。替换草稿前可以先下载当前版本。另一标签页已保存新版时，点击「重新载入最近草稿」。若浏览器提示「未保存」，可从当前页面下载已通过校验的版本。

### 模块浏览与导出

1. 上传 PDM 后，在「业务模块」树中选择模块；浏览范围默认包含子模块。「全部模块」显示整库，「根目录表」仅显示未归属 Package 的表。
2. 表列表、搜索和 ER 图随模块切换。ER 图勾选「显示跨模块关联」后，显示直接关联的外部表，并以虚线边框标识。
3. 顶部「导出…」打开整库导出面板；模块栏「导出当前模块」预选当前模块；详情「导出此表」预选该表。面板内可切换范围、取消包含子模块或手动多选表，勾选跨页保留。
4. 选择文件格式，核对表数、字段数、外部依赖及导出清单，再点击下载。空范围禁止下载；预览过期时需重新预览。

数据字典导出包含完整字段、索引、注释和双向关系，并标明未包含的关联表。SQL 提供以下外键策略：

| 策略 | 生成结果 |
| --- | --- |
| 仅范围内外键 | 只生成导出表之间的外键，默认选项 |
| 保留外部外键 | 保留指向未导出表的外键，运行前需确保依赖表已存在 |
| 补齐依赖表 | 递归加入被引用表，处理循环依赖，并展示新增表数量 |

新面板默认关闭 `DROP TABLE`。顶部整库快捷菜单、原有 SQL 下载及 GET 接口保留原行为，其中 SQL 仍默认包含 DROP。SQLite 外键写入 `CREATE TABLE`；新面板会提示缺失字段映射而未生成的外键。

新建或移动模块、调整已有表的模块归属、删除空模块已列入待评审的[业务模块维护草案](specs/003-business-module-maintenance/003-business-module-maintenance-spec.md)。

当前已完成导出优化第一阶段。内容预设、搜索结果全量导出和后台导出任务尚未实现，见[后续规划与导出 API 说明](docs/export-improvements.md)。历史改动见[更新日志](CHANGELOG.md)。

### 备注查看

1. 点击「加载示例数据」，选择 `t_order`，切换右侧「备注」页查看描述与附注；点击字段旁的备注按钮查看字段 Comment 和 Notes。
2. ER 图下方显示便签摘要，点击后在右侧阅读全文；「便签列表」也可从表列表视图打开，按当前模块及「便签来源图」筛选。来源图筛选只影响便签。
3. 「定位到」使用文件中明确的符号关联；无关联对象的便签仍可阅读。空模块可以包含便签。便签安排在独立区域，未还原 PowerDesigner 原始坐标。
4. 长正文默认折叠，可展开和复制；大模型默认收起便签区域。正文转换缓存有容量限制，重新上传会刷新缓存，旧模型版本的备注请求返回 409。

目前读取表／字段的 `a:Description`、`a:Annotation`，以及 `TextSymbol`／`NoteSymbol` 的 `a:Text`（或引用的 Note/Text 对象）。保留符号在不同图中的独立展示及 SourceSymbol/DestinationSymbol 明确关联。内置备注和 `backend/tests/fixtures/notes.pdm` 均为构造样例，尚未用真实 PowerDesigner 导出文件验证版本兼容性。首版展示纯文本；字体、图片、原始排版、Notes 全文搜索与正文导出尚未实现。

### 大模型浏览与验证

- 达到 500 张表或 1,000 条关系时，先显示虚拟表列表；进入 ER 视图时才加载图数据。大图默认网格布局、关闭小地图和连线动画，并只渲染视口附近的节点。
- 分层与环形布局在 Web Worker 中计算，切换视图或布局会取消旧任务；已完成的布局在当前页面内缓存。大图可拖动浏览，点击「适应视图」查看全图；选表后可切换「一层关联」。
- 表详情和单表 DDL 按需缓存；字段编辑区每页最多显示 50 个字段。切表、搜索或切换 DDL 方言时会取消旧请求。
- 在 `frontend/` 执行 `npm test` 运行图算法与模块筛选回归测试，`npm run build` 验证生产构建。启动开发服务后，打开 `/tests/performance.html` 可用 1,000 张合成表检查滚动、布局切换和页面响应；该测试页面不包含在生产构建中。
- 在 `backend/` 执行 `pip install -r requirements-dev.txt`，再运行 `python -m unittest discover -s tests -v`，验证模块、搜索范围、导出接口及文件内容。`backend/tests/fixtures/modules.pdm` 可上传测试嵌套模块及跨模块关系。
- 备注测试覆盖 RTF 中文编码、Unicode、异常格式、空备注、长正文、嵌套模块、多图展示、分页、缓存及模型版本更新；可上传 `backend/tests/fixtures/notes.pdm` 查看无表模块和多图便签。
- 编辑回归用例覆盖复合主外键、数值精度、删除影响预览、草稿恢复和 PDM 导出后重新解析。

### 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | React 18、TypeScript 5、Vite 5、Ant Design 5、@xyflow/react (React Flow)、dagre（层次布局） |
| 后端 | Python 3.10+、FastAPI 0.115、uvicorn、lxml、Pydantic v2、openpyxl（Excel 导出） |
| 通信 | REST + JSON，前端开发期由 Vite 代理 `/api` 到后端 |

### 项目结构

```text
pdm-viewer/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── pdm_parser.py    # 解析与模块层级
│   │   ├── pdm_edit.py      # 源 XML 编辑与依赖检查
│   │   ├── storage.py       # 内存模型与范围搜索
│   │   ├── export_scope.py  # 导出范围、依赖与预览
│   │   ├── ddl.py / exporters.py  # SQL 与多格式文件生成
│   │   ├── routers/         # HTTP 接口
│   │   └── schemas.py       # Pydantic 响应与导出参数
│   ├── tests/              # 模块与导出测试、脱敏样例
│   ├── sample.pdm
│   ├── requirements.txt    # 生产依赖
│   ├── requirements-dev.txt # 测试依赖
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # 页面与导出入口
│   │   ├── components/     # 模块树、ER 图、详情、导出面板
│   │   ├── pdmDraft.ts / pdmEditing.ts  # 浏览器草稿与字段编辑类型
│   │   ├── modules.ts / exportOptions.ts  # 模块筛选与导出选项
│   │   ├── graph/          # 图布局、Worker、图显示数据
│   │   ├── hooks/
│   │   └── api/ / types/ / styles/  # HTTP 调用、类型、样式
│   ├── tests/              # 图回归测试与大模型测试页
│   ├── package.json
│   ├── vite.config.ts
│   ├── nginx.conf
│   └── Dockerfile
├── docs/export-improvements.md
├── AGENTS.md
├── CHANGELOG.md
└── docker-compose.yml
```

### 本地开发

需要本机已安装 Node.js 18+ 和 Python 3.10+。

1. 启动后端（监听 8000 端口）：

   ```bash
   cd backend
   python -m venv venv
   source venv/bin/activate          # Windows 用 venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```

2. 另开一个终端启动前端（监听 5173 端口）：

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

3. 浏览器打开 `http://localhost:5173/`，点「加载示例数据」即可看到效果，也可以直接拖入自己的 `.pdm` 文件。

### 生产部署

推荐使用仓库根目录自带的 docker-compose 编排（前后端两个容器）。前端容器里 nginx 托管静态文件，并把 `/api`、`/docs`、`/openapi.json` 反代到后端容器，对外只开一个端口。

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
- nginx 对 `/api/` 的请求体限制为 52 MiB，代理读写超时为 120 秒。

### API 一览

下表路径均以 `/api/v1` 为前缀。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/pdm/upload` | 上传 `.pdm` 文件，返回 model_id 与 tables/columns/references 摘要 |
| POST | `/pdm/restore` | 重新解析草稿文件，返回含新模型 ID 的模型详情 |
| POST | `/pdm/edit` | 提交编辑，返回影响预览或更新后的 PDM XML |
| GET | `/models/{model_id}/tables/{table_id}/editing` | 读取可编辑字段、主键顺序、可引用的键与当前表定义的外键 |
| POST | `/pdm/load-sample` | 直接加载内置示例模型，返回结构同 upload |
| GET  | `/models` | 当前内存中已解析的所有模型列表（按创建时间倒序，摘要信息） |
| GET  | `/models/{model_id}` | 模型概览 |
| GET  | `/models/{model_id}/tables` | 表列表（轻量，用于左侧树 + 列表视图） |
| GET  | `/tables/{table_id}` | 单表详情（字段、索引、主外键、被引用关系） |
| GET  | `/models/{model_id}/graph` | ER 图数据（nodes + edges，含层次/环形/网格布局支持） |
| GET  | `/models/{model_id}/search?q=` | 搜索表/字段；可选 `module_id` 含子模块，空值仅根目录表，省略搜索全部 |
| GET | `/models/{model_id}/tables/{table_id}/notes` | 表 Notes 全文与有备注字段的摘要清单 |
| GET | `/models/{model_id}/tables/{table_id}/columns/{column_id}/notes` | 指定字段 Comment 与 Notes 全文 |
| GET | `/models/{model_id}/diagram-notes` | 便签摘要分页；可选 module_id、diagram_id、offset、limit（1–50，默认 12） |
| GET | `/models/{model_id}/diagram-notes/{note_id}` | 指定便签全文与明确关联表 ID |
| GET  | `/models/{model_id}/ddl?dialect=mysql` | 整库 DDL（方言可选 mysql/postgresql/oracle/sqlserver/sqlite） |
| GET  | `/tables/{table_id}/ddl?dialect=mysql` | 单表 DDL |
| GET  | `/models/{model_id}/export/{fmt}` | 整库快捷导出：xlsx / csv / md / json |
| POST | `/models/{model_id}/export/preview` | 按 JSON 选项预览导出范围、数量与依赖，返回 preview_token |
| POST | `/models/{model_id}/export` | 同一组选项附带 preview_token 下载文件；格式增加 sql |
| GET  | `/pdm/sample` | 示例 PDM 文件原文 |

`/pdm/restore` 和 `/pdm/edit` 均使用 `multipart/form-data`，`file` 为当前完整 PDM。编辑时还需提交 JSON 字符串 `change`（`kind` 为 `save_table`、`save_reference` 或 `delete`）和 UUID 格式的 `edit_id`。如返回含 `impacts` 和 `confirmation` 的 JSON，核对影响后，在原请求中附上 `confirmation` 再提交。成功响应正文为 XML，`X-PDM-Model-Id` 响应头给出对应的模型 ID。查询单表详情或 DDL 时可传 `model_id`，选定要读取的模型版本。

范围导出先向 `/models/{model_id}/export/preview` 提交 JSON（例如 `{"format":"xlsx","scope":"all"}`），再把返回的 `preview_token` 加入同一组选项，提交到 `/models/{model_id}/export`。`scope` 可为 `all`、`module`、`tables`；模块和手动选表分别使用 `module_id`、`table_ids`。选项或模型变化会使旧预览下载返回 409；空范围下载返回 422。完整字段与示例见[导出 API 说明](docs/export-improvements.md#第一阶段-api-使用)。

备注接口可传 `revision`（模型概览的 `created_at`），模型更新后返回 409，防止读取旧内容；`module_id` 和 `diagram_id` 省略表示全部，空字符串分别表示根目录和未归属图。模型概览仅携带备注数量、来源图元数据和标记，正文经专用接口加载。

### 限制 / 支持范围

- 首次上传的 XML PDM 文件上限为 50 MiB。二进制 PDM 请先在 PowerDesigner 中另存为 XML 格式。
- 服务重启后可从本浏览器已保存的草稿重新解析。`backend/debug_uploads/` 中的诊断文件不会随进程重启自动清理，请勿提交私有模型或日志
- 支持 PDM 结构：标准 `a=`（attribute）/ `c=`（collection）/ `o=`（object）命名空间的 PowerDesigner PDM XML，表可直接挂在根 `o:Model`，也可分散在任意深度的 `o:Package` 下
- 暂不支持：PDM 中的物理视图、存储过程、触发器、跨文件引用（Proxy/Shortcut）、扩展自定义脚本；这些对象保留在 PDM 中。查看器当前主要解析表、列、主键、索引与外键关系，完整性取决于源文件内容

---

## 繁體中文

pdm-peek 是可自行部署的 PowerDesigner `.pdm` 瀏覽與編輯工具。將 XML 格式的 PDM 拖入瀏覽器，即可檢視 ER 圖、搜尋資料表與欄位、修改資料表結構與外鍵，並下載編輯後的模型。

檔案上傳至你部署的 FastAPI 後端解析；本機部署時，處理發生在本機。解析後的模型保存在行程記憶體，重啟後清空；解析異常或結果為零張表時，原始上傳檔案可能寫入後端的 `debug_uploads/` 目錄。最近一次儲存成功的編輯草稿可在同一瀏覽器中恢復。

### 主要功能

- 拖拉上傳 `.pdm` 檔案，支援 PowerDesigner 12/15/16/17 匯出的版本
- **解析能力強化**：同時支援「根 Model 直接掛表」與「多層 `Package` 巢狀組織」兩種常見 PDM 結構（大型複雜 PDM 的表常分散在多個子 Package 下，都會被遞迴掃描並正確去重）
- 左側模型樹瀏覽所有資料表，支援**篩選搜尋** — 依資料表名/代碼、欄位名/代碼、備註全文檢索，命中結果會標註「表 / 欄位」標籤區分來源
- **模組瀏覽**：保留 Package 層級及模組路徑；點選模組後，資料表列表、搜尋與 ER 圖按模組及子模組篩選。支援根目錄表、空模組與同名模組；ER 圖可選擇顯示直接跨模組關聯，並以虛線標示外部表。
- 中間區域可在「ER 圖」與「資料表清單」兩種檢視之間切換
- ER 圖以 React Flow 呈現，提供多種佈局（橫向層次 LR、縱向層次 TB、環狀、方格）、適應視窗、重新套用佈局、節點 hover 時高亮度關聯連線
- 右側詳情面板顯示欄位清單（代碼 / 名稱 / 型別 / 非空 ✔️）、索引、主鍵、外鍵與被參考關聯
- **Notes 與圖上便箋**：右側「备注」頁顯示表／欄位的 Description、Annotation；便箋提供摘要、全文、模組及來源圖篩選與明確關聯表定位。正文按需載入，RTF 轉換為保留段落的純文字。
- **DDL 生成**：支援 MySQL / PostgreSQL / Oracle / SQL Server / SQLite 五種方言預覽，可複製單表 DDL，或在頂部「导出…」下拉選單中選擇「导出 DDL」，依目前方言下載整庫 `.sql` 檔案
- **範圍匯出**：Excel、CSV（ZIP）、Markdown、JSON 與 SQL 均支援整庫、模組、單表及多選表，提供數量預覽、外鍵策略與 SQL DROP 開關。操作方式見下方說明。
- 左右兩側欄可收合、可拖曳調整寬度；折疊按鈕 z-index 頂層避免與拖曳把手衝突
- 內附一份電商範例模型（按「載入範例資料」即可預覽，無需上傳）

### 在瀏覽器編輯 PDM

1. 上傳最大 50 MiB 的 XML PDM，或按「加载示例数据」試用。首頁會顯示最近一次儲存的草稿檔名與時間，按「继续上次编辑」即可開啟。草稿存放在目前瀏覽器、目前網站的 IndexedDB 中，服務重啟後仍可還原。
2. 選取資料表，在右側「结构」頁直接修改欄位代碼、名稱、完整型別、非空屬性與註解，也可增刪欄位或調整複合主鍵順序。按表名旁的「维护」可修改表名、代碼與註解，或分別填寫欄位長度、數值精度及小數位數。兩個入口共用待套用的修改，換頁或關閉「维护」視窗後可接續編輯。
3. 按「应用」整批驗證並儲存。驗證失敗時可依提示修正欄位再送出。「撤销修改」會還原至上次套用的版本。切換資料表前若仍有待套用的修改，可選「应用并继续」「放弃修改」或「留在当前表」。
4. 在模組列按「新建表」，選擇根目錄或既有模組。該位置只有一張實體圖時會自動選取，有多張時需指定一張。維護外鍵時先選取子表，再按「编辑外键」，選擇父表與父鍵，依父鍵順序逐一對應子欄位。兩端資料表均在所選實體圖上時，編輯器可寫入關聯線。
5. 刪除資料表或欄位、修改被參照的鍵或解除欄位與定義域的繫結時，先檢視連帶影響，再確認套用。遇到無法處理的擴充參照時，編輯器會指出來源並停止本次修改。
6. 開啟頂部「导出…」旁的下拉選單，選「导出 PDM」下載整份已套用的模型，預設檔名為 `原檔名-edited.pdm`。未編輯時，下載內容與原檔逐位元組相同。取代草稿前可先下載目前版本。若其他分頁已儲存新版，按「重新载入最近草稿」。若瀏覽器顯示「未保存」，仍可從目前頁面下載已通過驗證的版本。

### 模組瀏覽與匯出

1. 上傳 PDM 後，在「业务模块」樹中選擇模組，瀏覽範圍預設包含子模組。「全部模块」顯示整庫，「根目录表」僅顯示未歸屬 Package 的表。以下按鈕名稱對應目前的簡體中文介面。
2. 表清單、搜尋與 ER 圖隨模組切換。ER 圖勾選「显示跨模块关联」後，顯示直接關聯的外部表，並以虛線邊框標示。
3. 頂部「导出…」開啟整庫匯出面板；模組列「导出当前模块」預選目前模組；詳情「导出此表」預選該表。面板內可切換範圍、取消包含子模組或手動多選表，勾選跨頁保留。
4. 選擇格式，核對表數、欄位數、外部相依與匯出清單後下載。空範圍禁止下載；預覽過期時需重新預覽。

資料字典包含完整欄位、索引、備註與雙向關聯，並標示未包含的關聯表。SQL 提供以下外鍵策略：

| 策略 | 生成結果 |
| --- | --- |
| 僅範圍內外鍵 | 僅生成匯出表之間的外鍵，預設選項 |
| 保留外部外鍵 | 保留指向未匯出表的外鍵，執行前需確保相依表已存在 |
| 補齊相依表 | 遞迴加入被引用表，處理循環相依，並顯示新增表數量 |

新面板預設關閉 `DROP TABLE`。頂部整庫快捷選單、原有 SQL 下載與 GET 介面保留原行為，其中 SQL 仍預設包含 DROP。SQLite 外鍵寫入 `CREATE TABLE`；新面板會提示缺少欄位對應而未生成的外鍵。

建立或移動模組、調整既有資料表的歸屬及刪除空模組已列入待評審的[業務模組維護草案（簡體中文）](specs/003-business-module-maintenance/003-business-module-maintenance-spec.md)。

目前已完成匯出優化第一階段。內容預設、搜尋結果全量匯出與背景匯出工作尚未實作，見[後續規劃與匯出 API 說明（簡體中文）](docs/export-improvements.md)。歷史改動見[更新日誌](CHANGELOG.md)。

### 備註查看

1. 載入範例後選擇 `t_order`，切換右側「备注」頁；欄位旁的備註按鈕可查看 Comment 與 Notes。
2. ER 圖下方提供便箋摘要，「便签列表」也可從表列表開啟。按目前模組及「便签来源图」篩選；來源圖只影響便箋。點選摘要在右側閱讀全文，有明確關聯時可定位到表，無表模組也可查看便箋。
3. 長正文可展開與複製，大模型預設收起便箋區域。正文快取有容量限制，重新上傳會刷新；舊模型版本的請求回傳 409。

目前讀取 `a:Description`、`a:Annotation`，以及 TextSymbol／NoteSymbol 的 `a:Text` 或引用的 Note/Text 物件，保留不同圖的符號展示及明確連結。內附範例與 `backend/tests/fixtures/notes.pdm` 的備註為構造樣例，尚未以真實 PowerDesigner 匯出檔驗證版本相容性。首版為純文字及獨立便箋區域；字型、圖片、原始排版／座標、Notes 全文搜尋與正文匯出尚未實作。

### 大模型瀏覽與驗證

- 達到 500 張表或 1,000 條關聯時，先顯示虛擬表列表；進入 ER 視圖時才載入圖資料。大圖預設網格佈局、關閉小地圖與連線動畫，僅渲染視口附近的節點。
- 分層與環形佈局在 Web Worker 計算，切換視圖或佈局會取消舊工作；已完成的佈局在目前頁面內快取。可拖動瀏覽、按「适应视图」查看全圖，或選表後切換「一层关联」。
- 表詳情與單表 DDL 按需快取；欄位編輯區每頁最多顯示 50 個欄位。切表、搜尋或切換 DDL 方言會取消舊請求。
- 在 `frontend/` 執行 `npm test` 與 `npm run build`。開發服務的 `/tests/performance.html` 提供 1,000 張合成表驗證滾動與佈局回應；此測試頁不包含於正式構建。
- 在 `backend/` 執行 `pip install -r requirements-dev.txt`，再執行 `python -m unittest discover -s tests -v`，驗證模組、搜尋範圍、匯出介面與檔案內容。可上傳 `backend/tests/fixtures/modules.pdm` 測試巢狀模組及跨模組關聯。
- `backend/tests/fixtures/notes.pdm` 與備註測試涵蓋中文 RTF、Unicode、異常／空備註、長正文、巢狀模組、多圖、分頁、快取及版本更新。
- 編輯迴歸測試涵蓋複合主外鍵、數值精度、刪除影響預覽、草稿還原及 PDM 匯出後重新解析。

### 技術棧

| 層 | 技術 |
| --- | --- |
| 前端 | React 18、TypeScript 5、Vite 5、Ant Design 5、@xyflow/react (React Flow)、dagre（階層式佈局） |
| 後端 | Python 3.10+、FastAPI 0.115、uvicorn、lxml、Pydantic v2、openpyxl（Excel 匯出） |
| 通訊 | REST + JSON，前端開發期由 Vite 將 `/api` 代理到後端 |

### 專案結構

```text
pdm-viewer/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── pdm_parser.py    # 解析與模組層級
│   │   ├── pdm_edit.py      # 原始 XML 編輯與相依檢查
│   │   ├── storage.py       # 記憶體模型與範圍搜尋
│   │   ├── export_scope.py  # 匯出範圍、相依與預覽
│   │   ├── ddl.py / exporters.py  # SQL 與多格式檔案生成
│   │   ├── routers/         # HTTP 介面
│   │   └── schemas.py       # Pydantic 回應與匯出參數
│   ├── tests/              # 模組與匯出測試、去識別範例
│   ├── sample.pdm
│   ├── requirements.txt    # 正式依賴
│   ├── requirements-dev.txt # 測試依賴
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # 頁面與匯出入口
│   │   ├── components/     # 模組樹、ER 圖、詳情、匯出面板
│   │   ├── pdmDraft.ts / pdmEditing.ts  # 瀏覽器草稿與欄位編輯型別
│   │   ├── modules.ts / exportOptions.ts  # 模組篩選與匯出選項
│   │   ├── graph/          # 圖佈局、Worker、圖顯示資料
│   │   ├── hooks/
│   │   └── api/ / types/ / styles/  # HTTP 呼叫、型別、樣式
│   ├── tests/              # 圖回歸測試與大模型測試頁
│   ├── package.json
│   ├── vite.config.ts
│   ├── nginx.conf
│   └── Dockerfile
├── docs/export-improvements.md
├── AGENTS.md
├── CHANGELOG.md
└── docker-compose.yml
```

### 本機開發

本機需先安裝 Node.js 18+ 與 Python 3.10+。

1. 啟動後端（監聽 8000 埠）：

   ```bash
   cd backend
   python -m venv venv
   source venv/bin/activate          # Windows 請用 venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```

2. 另開一個終端啟動前端（監聽 5173 埠）：

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

3. 瀏覽器開啟 `http://localhost:5173/`，按「載入範例資料」即可看到效果，也可以直接拖入自己的 `.pdm` 檔案。

### 正式部署

推薦使用倉庫根目錄附帶的 docker-compose 編排（前後端兩個容器）。前端容器以 nginx 代管靜態檔案，並把 `/api`、`/docs`、`/openapi.json` 反向代理到後端容器，對外只開一個連接埠。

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
- nginx 對 `/api/` 的請求本文限制為 52 MiB，代理讀寫逾時為 120 秒。

### API 總覽

下表路徑均以 `/api/v1` 為前綴。

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| POST | `/pdm/upload` | 上傳 `.pdm` 檔案，回傳 model_id 與 tables/columns/references 摘要 |
| POST | `/pdm/restore` | 重新解析草稿檔案，回傳含新模型 ID 的模型詳情 |
| POST | `/pdm/edit` | 提交編輯，回傳影響預覽或更新後的 PDM XML |
| GET | `/models/{model_id}/tables/{table_id}/editing` | 讀取可編輯欄位、主鍵順序、可參照的鍵及目前資料表定義的外鍵 |
| POST | `/pdm/load-sample` | 直接載入內建範例模型，回傳結構同 upload |
| GET  | `/models` | 目前記憶體中已解析的所有模型列表（依建立時間倒序，僅摘要） |
| GET  | `/models/{model_id}` | 模型概覽 |
| GET  | `/models/{model_id}/tables` | 資料表清單（左側樹 + 清單檢視用） |
| GET  | `/tables/{table_id}` | 單一資料表詳情（欄位、索引、主鍵、外鍵、被參考關聯） |
| GET  | `/models/{model_id}/graph` | ER 圖資料（nodes + edges，支援階層/環狀/方格佈局） |
| GET  | `/models/{model_id}/search?q=` | 搜尋表/欄位；可選 `module_id` 含子模組，空值僅根目錄表，省略搜尋全部 |
| GET | `/models/{model_id}/tables/{table_id}/notes` | 表 Notes 全文及有備註欄位的摘要 |
| GET | `/models/{model_id}/tables/{table_id}/columns/{column_id}/notes` | 指定欄位 Comment 與 Notes 全文 |
| GET | `/models/{model_id}/diagram-notes` | 便箋摘要分頁；module_id、diagram_id、offset、limit（1–50，預設 12） |
| GET | `/models/{model_id}/diagram-notes/{note_id}` | 便箋全文及明確關聯的表 ID |
| GET  | `/models/{model_id}/ddl?dialect=mysql` | 整庫 DDL（方言：mysql/postgresql/oracle/sqlserver/sqlite） |
| GET  | `/tables/{table_id}/ddl?dialect=mysql` | 單表 DDL |
| GET  | `/models/{model_id}/export/{fmt}` | 整庫快捷匯出：xlsx / csv / md / json |
| POST | `/models/{model_id}/export/preview` | 以 JSON 選項預覽範圍、數量與相依，回傳 preview_token |
| POST | `/models/{model_id}/export` | 相同選項加上 preview_token 下載檔案；格式增加 sql |
| GET  | `/pdm/sample` | 範例 PDM 檔案原文 |

`/pdm/restore` 與 `/pdm/edit` 均使用 `multipart/form-data`，`file` 為目前完整的 PDM。編輯時另須傳入 JSON 字串 `change`（`kind` 為 `save_table`、`save_reference` 或 `delete`）及 UUID 格式的 `edit_id`。若回傳含 `impacts` 與 `confirmation` 的 JSON，核對影響後，在原請求附上 `confirmation` 再次送出。成功時回傳 XML，`X-PDM-Model-Id` 回應標頭提供對應的模型 ID。查詢單表詳情或 DDL 時可傳入 `model_id`，選定要讀取的模型版本。

範圍匯出先向 `/models/{model_id}/export/preview` 提交 JSON（例如 `{"format":"xlsx","scope":"all"}`），再將回傳的 `preview_token` 加入相同選項，提交至 `/models/{model_id}/export`。`scope` 可為 `all`、`module`、`tables`；模組與手動選表分別使用 `module_id`、`table_ids`。選項或模型變更後，舊預覽下載回傳 409；空範圍下載回傳 422。完整欄位見[匯出 API 說明（簡體中文）](docs/export-improvements.md#第一阶段-api-使用)。

備註介面可傳 `revision`（模型的 `created_at`），版本更新後回傳 409。`module_id`／`diagram_id` 省略代表全部，空字串分別代表根目錄／未歸屬圖。模型概覽只包含備註數量、圖中繼資料及標記，正文透過專用介面載入。

### 限制 / 支援範圍

- 首次上傳的 XML PDM 檔案上限為 50 MiB。二進位 PDM 請先在 PowerDesigner 中另存為 XML 格式。
- 服務重啟後可從本瀏覽器已儲存的草稿重新剖析。`backend/debug_uploads/` 中的診斷檔案不會隨行程重啟自動清理，請勿提交私有模型或日誌
- 支援的 PDM 結構：標準 `a=`（attribute）/ `c=`（collection）/ `o=`（object）命名空間的 PowerDesigner PDM XML；表可直接掛在根 `o:Model`，也可分散在任意深度的 `o:Package` 下
- 暫不支援：PDM 內的實體檢視、預存程序、觸發程序、跨檔案引用（Proxy/Shortcut）、擴充自訂指令碼；這些物件保留於 PDM。檢視器目前主要解析表、欄位、主鍵、索引與外鍵關聯，完整性取決於來源檔案內容

---

## English

pdm-peek is a self-hosted viewer and editor for PowerDesigner `.pdm` files. Drop an XML PDM into the browser to explore its ER diagram, search tables and columns, edit table definitions and foreign keys, and download the updated model.

Files are uploaded to the FastAPI backend you deploy. With a local deployment, processing stays on your machine. Parsed models live in process memory and disappear on restart; failed or zero-table parses may save the original upload in the backend’s `debug_uploads/` directory. The latest saved editing draft can be restored from the same browser.

### Features

- Drag-and-drop upload of `.pdm` files exported by PowerDesigner 12 / 15 / 16 / 17
- **Robust parsing**: handles both "tables under the root `o:Model`" and "tables nested inside arbitrarily deep `Package` hierarchies" layouts typically seen in large models — all tables are recursively scanned, de-duplicated, and correctly rendered
- Model tree on the left with **search & filter** — match on table/code, column/code, or comments; results are tagged as "Table" and/or "Column" to indicate where the hit occurred
- **Module browsing** preserves Package hierarchy and paths. Selecting a module filters tables, search, and the ER graph, including descendants. Root tables, empty packages, and identically named packages are handled separately. Optional cross-module context shows direct neighbors with dashed borders.
- Center area toggles between an ER diagram view and a table-list view
- ER diagram (React Flow) supports multiple layouts: hierarchical left-to-right / top-to-bottom, circular, grid; plus fit-to-view, reapply-layout, and hover highlighting of connected tables
- Right-hand inspector shows columns (code / name / type / not-null ✔️), indexes, primary keys, and both outgoing (FK) and incoming (references FK) relationships
- **Notes and diagram annotations** — read table/column Description and Annotation in the inspector; browse diagram-note previews and full text, filter by module/source diagram, and locate explicitly linked tables. Text loads on demand; RTF is converted to plain text with paragraphs preserved.
- **DDL generation** for five dialects: MySQL / PostgreSQL / Oracle / SQL Server / SQLite, with per-table copy and download. Choose “导出 DDL” from the header export menu to download a whole-model `.sql` file in the selected dialect
- **Scoped exports** — Excel, CSV (ZIP), Markdown, JSON, and SQL support whole models, modules, single tables, and table selections, with count previews, FK policies, and a SQL DROP switch. See the workflow below.
- Both side panels are collapsible and drag-resizable; collapse buttons are top-most (z-index) so they don't accidentally trigger the resize handle
- Ships with a sample e-commerce model (click "Load sample data" to try it without a file)

### Editing a PDM in the browser

1. Upload an XML PDM up to 50 MiB or open the sample with “加载示例数据”. The home page shows the filename and save time of the latest draft. Choose “继续上次编辑” to reopen it. The browser keeps one draft for this site in IndexedDB and can restore it after a server restart.
2. Select a table and open “结构” in the inspector. Edit column codes, names, type declarations, nullability and comments, add or remove columns, or reorder a composite primary key. Choose “维护” beside the table name to change its name, code or comment, or enter length, precision and scale separately. Both views share pending edits across pages and when you close the dialog.
3. Choose “应用” to validate and save the batch. If validation fails, correct the indicated field and retry. “撤销修改” restores the last applied version. Switching tables with pending edits gives you three choices, “应用并继续” (apply and continue), “放弃修改” (discard), or “留在当前表” (stay).
4. Choose “新建表” in the module bar to create a table at the root or in an existing package. A sole physical diagram at that location is selected automatically. If several exist, choose one. To maintain a foreign key, select the child table, open “编辑外键”, choose the parent table and key, and map a child column to each parent column in key order. The editor can add a relationship line when both tables appear on the chosen diagram.
5. Review affected objects before confirming a table or column deletion, a change to a referenced key, or the removal of a column’s domain binding. If an extension reference prevents an edit, the editor reports its source and stops the operation.
6. Open the arrow beside “导出…” and choose “导出 PDM” to download the entire applied model as `original-name-edited.pdm`. An unedited download is byte-for-byte identical to the upload. You can download the current version before replacing a draft. If another tab has saved a newer draft, choose “重新载入最近草稿”. If browser storage fails, download the validated version from the open page.

### Module browsing and export workflow

1. Select a package in the module tree after uploading a PDM. Browsing includes descendants. “全部模块” shows the whole model; “根目录表” shows tables outside any Package. Labels here match the current Simplified Chinese UI.
2. The table list, search, and ER graph follow the selected module. Enable “显示跨模块关联” to show directly related external tables with dashed borders.
3. Open “导出…” in the header for a whole-model export, “导出当前模块” for the current module, or “导出此表” in the inspector for one table. In the dialog, change scope, exclude descendants, or select multiple tables; selections persist across pages.
4. Choose a format, review table/column counts, external dependencies, and the table list, then download. Empty scopes cannot be downloaded; expired previews must be refreshed.

Data dictionaries include complete columns, indexes, comments, and both relationship directions, marking related tables that are absent from the file. SQL offers these FK policies:

| Policy | Result |
| --- | --- |
| Internal only | Generate FKs between exported tables; the default |
| Preserve external FKs | Keep FKs to omitted tables; those dependencies must already exist when executing SQL |
| Include dependencies | Recursively add referenced tables, handle cycles, and show the added table count |

The new dialog defaults `DROP TABLE` to off. Existing whole-model shortcuts, SQL downloads, and GET endpoints retain their behavior, including DROP by default for SQL. SQLite FKs are declared in `CREATE TABLE`; the new dialog reports FKs omitted because column mappings are incomplete.

Export phase one is complete. Content presets, exporting all search matches, and background export jobs remain planned. See the [export roadmap and API guide (Simplified Chinese)](docs/export-improvements.md) and [changelog](CHANGELOG.md).

Creating and moving packages, moving existing tables between packages, and deleting empty packages are proposals awaiting review. [Module maintenance proposal (Simplified Chinese)](specs/003-business-module-maintenance/003-business-module-maintenance-spec.md)

### Reading notes

1. Load the sample, select `t_order`, and open the inspector’s “备注” tab. Column note buttons open Comment and Notes for that column.
2. ER views show a separate note shelf. “便签列表” also works from the table-list view. Filter by the current module and “便签来源图”; the diagram filter affects notes only. Click a preview to read full text and locate explicitly linked tables. Packages without tables can still contain notes.
3. Expand or copy long text. Large models initially hide the shelf. Derived-text caches are bounded and refreshed on reupload; stale model revisions return 409.

Supported structures are `a:Description`, `a:Annotation`, and TextSymbol/NoteSymbol `a:Text` or referenced Note/Text objects, including placements on multiple diagrams and explicit symbol links. Notes in the bundled sample and `backend/tests/fixtures/notes.pdm` are constructed fixtures; compatibility with actual PowerDesigner exports has not yet been verified. This first version uses plain text and a separate shelf. Fonts, images, original formatting/coordinates, Notes full-text search, and body exports remain unimplemented.

### Large models and validation

- Models with at least 500 tables or 1,000 references open in a virtual table list. Graph data loads on entering the ER view. Large graphs default to a grid, disable the minimap and animated edges, and render elements near the viewport.
- Hierarchical and circular layouts run in a Web Worker. Changing views/layouts cancels obsolete jobs; completed layouts are cached for the current page session. Pan to browse, use fit-to-view for an overview, or select a table and choose the one-hop relationship view.
- Table details and per-table DDL are cached on demand. The column editor shows up to 50 columns per page. Obsolete detail, search, and DDL requests are canceled.
- Run `npm test` and `npm run build` from `frontend/`. With the dev server running, `/tests/performance.html` provides 1,000 synthetic tables for scrolling, layout, and responsiveness checks. This test page is excluded from the production build.
- From `backend/`, run `pip install -r requirements-dev.txt`, then `python -m unittest discover -s tests -v` to check modules, search scopes, export APIs, and file contents. Upload `backend/tests/fixtures/modules.pdm` to exercise nested modules and cross-module references.
- Note tests and `backend/tests/fixtures/notes.pdm` cover Chinese RTF, Unicode, malformed/empty notes, long text, nested modules, multiple diagrams, pagination, caches, and model revisions.
- Editing tests cover composite keys and foreign keys, numeric precision, deletion previews, draft restoration, and parsing an exported PDM again.

### Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript 5, Vite 5, Ant Design 5, @xyflow/react (React Flow), dagre (hierarchical layouts) |
| Backend | Python 3.10+, FastAPI 0.115, uvicorn, lxml, Pydantic v2, openpyxl (Excel export) |
| Communication | REST + JSON; Vite proxies `/api` to the backend in development |

### Project layout

```text
pdm-viewer/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── pdm_parser.py    # Parser and Package hierarchy
│   │   ├── pdm_edit.py      # Source XML editing and dependency checks
│   │   ├── storage.py       # In-memory models and scoped search
│   │   ├── export_scope.py  # Export scopes, dependencies, previews
│   │   ├── ddl.py / exporters.py  # SQL and format generators
│   │   ├── routers/         # HTTP endpoints
│   │   └── schemas.py       # Pydantic responses and export options
│   ├── tests/              # Module/export tests and sanitized fixtures
│   ├── sample.pdm
│   ├── requirements.txt    # Runtime dependencies
│   ├── requirements-dev.txt # Test dependencies
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # Page layout and export entry points
│   │   ├── components/     # Module tree, graph, inspector, export dialog
│   │   ├── pdmDraft.ts / pdmEditing.ts  # Browser drafts and column editing types
│   │   ├── modules.ts / exportOptions.ts  # Module filtering and export options
│   │   ├── graph/          # Layout Worker and graph display data
│   │   ├── hooks/
│   │   └── api/ / types/ / styles/  # HTTP calls, shared types, styles
│   ├── tests/              # Graph tests and large-model test page
│   ├── package.json
│   ├── vite.config.ts
│   ├── nginx.conf
│   └── Dockerfile
├── docs/export-improvements.md
├── AGENTS.md
├── CHANGELOG.md
└── docker-compose.yml
```

### Local development

Requires Node.js 18+ and Python 3.10+ on your machine.

1. Start the backend (port 8000):

   ```bash
   cd backend
   python -m venv venv
   source venv/bin/activate          # on Windows: venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```

2. In another terminal, start the frontend (port 5173):

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

3. Open `http://localhost:5173/` in your browser. Click "Load sample data" to see it in action, or drop in your own `.pdm` file.

### Production deployment

The repo ships with a docker-compose setup (separate frontend and backend containers). The frontend container serves the built site via nginx and proxies `/api`, `/docs` and `/openapi.json` to the backend — a single host port is all you need.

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
- nginx allows request bodies up to 52 MiB under `/api/` and sets proxy read and send timeouts to 120 seconds.

### API reference

All paths below use the `/api/v1` prefix.

| Method | Path | Description |
| --- | --- | --- |
| POST | `/pdm/upload` | Upload a `.pdm` file; returns model_id plus tables/columns/references summary |
| POST | `/pdm/restore` | Parse a saved PDM and return model details with a new ID |
| POST | `/pdm/edit` | Submit an edit and receive an impact preview or the updated PDM XML |
| GET | `/models/{model_id}/tables/{table_id}/editing` | Get editable columns, primary key order, available parent keys, and outgoing foreign keys |
| POST | `/pdm/load-sample` | Load the built-in sample model; same response shape as upload |
| GET  | `/models` | List all currently-parsed in-memory models (newest first, summary only) |
| GET  | `/models/{model_id}` | Model overview |
| GET  | `/models/{model_id}/tables` | Lightweight table list (for tree + table-list view) |
| GET  | `/tables/{table_id}` | Single table detail (columns, indexes, PKs, FKs, incoming references) |
| GET  | `/models/{model_id}/graph` | ER graph (nodes + edges) consumable by React Flow |
| GET  | `/models/{model_id}/search?q=` | Search tables/columns; optional `module_id` includes descendants; empty means root tables; omitted means all |
| GET | `/models/{model_id}/tables/{table_id}/notes` | Table Notes text and column-note metadata |
| GET | `/models/{model_id}/tables/{table_id}/columns/{column_id}/notes` | Column Comment and Notes text |
| GET | `/models/{model_id}/diagram-notes` | Note previews; module_id, diagram_id, offset, limit (1–50, default 12) |
| GET | `/models/{model_id}/diagram-notes/{note_id}` | Note text and explicitly linked table IDs |
| GET  | `/models/{model_id}/ddl?dialect=mysql` | Whole-model DDL. Dialects: mysql/postgresql/oracle/sqlserver/sqlite |
| GET  | `/tables/{table_id}/ddl?dialect=mysql` | Single-table DDL |
| GET  | `/models/{model_id}/export/{fmt}` | Whole-model shortcut: xlsx / csv / md / json |
| POST | `/models/{model_id}/export/preview` | Preview JSON export options; returns scope, counts, dependencies, and preview_token |
| POST | `/models/{model_id}/export` | Download with the same options plus preview_token; also supports sql |
| GET  | `/pdm/sample` | Raw sample PDM file |

Both `/pdm/restore` and `/pdm/edit` accept `multipart/form-data` with the complete current PDM in `file`. For edits, include `change` as a JSON string (`kind` is `save_table`, `save_reference`, or `delete`) and a UUID in `edit_id`. If the server returns JSON with `impacts` and `confirmation`, review the changes and resend the same request with that `confirmation` value. A completed edit returns XML with the corresponding model ID in the `X-PDM-Model-Id` response header. Pass the optional `model_id` query parameter to look up table details or single-table DDL for a specific model version.

For scoped exports, POST JSON such as `{"format":"xlsx","scope":"all"}` to `/models/{model_id}/export/preview`. Add the returned `preview_token` to the same options and POST to `/models/{model_id}/export`. The `scope` is `all`, `module` (using `module_id`), or `tables` (using `table_ids`). Changed models/options return 409 for stale previews; empty downloads return 422. See the [complete export API guide (Simplified Chinese)](docs/export-improvements.md#第一阶段-api-使用).

Note endpoints accept `revision` (the model overview’s `created_at`); stale revisions return 409. Omit `module_id`/`diagram_id` for all notes; empty strings select root notes/unassigned diagrams respectively. Model overviews carry only note counts, diagram metadata, and flags; dedicated endpoints supply text.

### Limitations / Supported PDM layouts

- Initial uploads accept XML PDM files up to 50 MiB. For a binary PDM, save a copy in XML format in PowerDesigner before uploading.
- Saved drafts can be parsed again after a service restart. Diagnostic files in `backend/debug_uploads/` are not automatically removed by restarting. Keep private models and logs out of commits
- Supported PDM layout: standard PowerDesigner XML using the `a=` (attribute) / `c=` (collection) / `o=` (object) namespace pattern. Tables may live directly under the root `o:Model` or be distributed across arbitrarily nested `o:Package` collections
- Not currently parsed: physical views, stored procedures, triggers, cross-file references (Proxy / Shortcut), and custom extension scripts. They are retained in the exported PDM. The viewer parses tables, columns, PKs, indexes, and FKs; completeness depends on the source file
