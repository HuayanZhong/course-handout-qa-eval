# 技术栈架构图（骨架版）

全栈 TypeScript 的分层技术架构：Electron 主进程负责本地文件选择、解析与缓存，原始讲义不出本机；前端运行于 Electron 渲染进程并经**受控 IPC** 与主进程交互；后端 NestJS + Zod 承载业务 API，通过 LangChain.js 编排 RAG 与模型调用；数据层采用本地工作区 + Supabase PostgreSQL / pgvector 按需同步。

```mermaid
flowchart TB
    U["教师 / 教研人员"]

    subgraph FRONTEND["前端层 · Next.js（Electron 渲染进程）"]
        direction LR
        PAGE["Next.js 页面与交互"]
        UI["Shadcn UI 组件"]
        CHART["ECharts 可视化<br/>分析报告图表（支持导出 PNG / CSV / PDF）"]
        PAGE --- UI
        PAGE --- CHART
    end

    subgraph DESKTOP["桌面端层 · Electron 主进程（本地优先）"]
        direction LR
        IPC["受控 IPC 通道"]
        MAIN["主进程服务<br/>本地文件选择 · 解析调度 · 本地缓存"]
        IPC --> MAIN
    end

    subgraph PARSER["解析层（运行于 Electron 主进程）"]
        direction LR
        PDF["pdfjs-dist<br/>PDF"]
        MAM["mammoth<br/>DOCX"]
        OFF["officeparser<br/>PPTX 等 Office 文档"]
    end

    subgraph BACKEND["后端层 · NestJS"]
        direction LR
        API["业务 API 与服务编排<br/>请求级身份校验"]
        ZOD["Zod<br/>输入 / 输出校验"]
        API --- ZOD
    end

    subgraph RAG["AI / RAG 链路层 · LangChain.js"]
        direction LR
        RET["混合召回<br/>BGE-M3 向量（1024 维）+ PostgreSQL 全文检索"]
        FUSE["RRF 融合与重排<br/>可选 bge-reranker-v2-m3 重排 · top 5～8"]
        GEN["提示构建与生成<br/>DeepSeek（OpenAI 兼容接口）· 仅依据片段回答 · 标注片段编号"]
        OUT["结构化输出与引用校验<br/>答案 / 引用编号 / 引用原文 / 依据说明<br/>不通过重生成一次"]
        RET --> FUSE --> GEN --> OUT
    end

    subgraph DATA["数据层 · 本地优先 + Supabase 按需同步"]
        direction LR
        LOCAL["本地工作区<br/>原始讲义 · 解析中间结果"]
        PG["Supabase PostgreSQL + pgvector<br/>HNSW 索引 · 全文检索"]
        RLS["Supabase RLS<br/>请求级身份校验"]
        VAULT["Supabase Vault / 系统凭据库<br/>密钥存储"]
        PG --- RLS
    end

    subgraph ENG["工程化"]
        direction LR
        TS["全栈 TypeScript"]
        BUILD["electron-builder<br/>桌面端打包"]
        PRIV["隐私与日志脱敏<br/>密钥不进代码与日志"]
    end

    U --> PAGE
    PAGE <-->|"受控 IPC"| IPC
    MAIN -->|"调用解析器"| PDF
    MAIN -->|"调用解析器"| MAM
    MAIN -->|"调用解析器"| OFF
    MAIN -->|"结构树 / 文本片段（页码 · 字符区间）"| LOCAL
    MAIN -->|"按需同步（可关闭）"| API
    PAGE <-->|"业务 API 请求 / 响应"| API
    API -->|"检索问答 / 评估请求"| RET
    API <-->|"数据集 · 配置 · 评测记录 · 片段索引"| PG
    API -.->|"密钥读取"| VAULT
    RET -->|"向量 / 全文检索查询"| PG

    classDef actor fill:#EEF4FF,stroke:#5B7FBD,color:#122544;
    classDef frontend fill:#EAF6FF,stroke:#2B8AC6,color:#0B2A3E;
    classDef desktop fill:#EAF7F0,stroke:#2F9A6A,color:#0E2E20;
    classDef parser fill:#F0F9EA,stroke:#5B9E3A,color:#1C2E10;
    classDef backend fill:#FFF4E5,stroke:#D98A1F,color:#3A2600;
    classDef rag fill:#F6EEFF,stroke:#8A5BD6,color:#261440;
    classDef data fill:#F2F2F2,stroke:#7A7A7A,color:#222222;
    classDef eng fill:#FFF8E1,stroke:#B8A230,color:#332D00;
    class U actor;
    class PAGE,UI,CHART frontend;
    class IPC,MAIN desktop;
    class PDF,MAM,OFF parser;
    class API,ZOD backend;
    class RET,FUSE,GEN,OUT rag;
    class LOCAL,PG,RLS,VAULT data;
    class TS,BUILD,PRIV eng;
    style FRONTEND fill:#F7FBFF,stroke:#9CCBE8
    style DESKTOP fill:#F6FCF9,stroke:#8FC9AE
    style PARSER fill:#F9FCF5,stroke:#A9CD90
    style BACKEND fill:#FFFBF4,stroke:#ECC18A
    style RAG fill:#FBF7FF,stroke:#BEA3E8
    style DATA fill:#FAFAFA,stroke:#BDBDBD
    style ENG fill:#FFFDF3,stroke:#D4C87A
```

## 分层与组件一句话说明

| 分层 | 组件 / 技术 | 一句话说明 |
| --- | --- | --- |
| 用户 | 教师、教研人员 | 系统的两类使用角色，通过前端页面使用讲义管理、检索问答、引用评估与分析报告能力。 |
| 前端层（Electron 渲染进程） | Next.js | 前端应用框架，承载各业务页面的路由、渲染与交互。 |
| 前端层 | Shadcn UI | 界面组件库，统一页面与交互组件风格。 |
| 前端层 | ECharts | 可视化图表库，用于分析报告的图表展示，报告支持导出 PNG / CSV / PDF。 |
| 桌面端层（Electron 主进程） | 受控 IPC 通道 | 渲染进程与主进程之间的受控调用通道，限定前端对本地能力的访问边界。 |
| 桌面端层 | Electron 主进程服务 | 负责本地文件选择、解析调度和本地缓存，使原始讲义不出本机。 |
| 解析层（运行于 Electron 主进程） | pdfjs-dist | 解析 PDF 讲义，提取文本与页码等定位信息。 |
| 解析层 | mammoth | 解析 DOCX 讲义，转换为结构化文本。 |
| 解析层 | officeparser | 解析 PPTX 等 Office 文档讲义。 |
| 后端层 | NestJS | 后端应用框架，承载业务 API、模块编排与请求级身份校验。 |
| 后端层 | Zod | 请求 / 响应的 Schema 定义与运行时校验，保证接口数据契约。 |
| AI / RAG 链路层 | LangChain.js | 编排混合召回、RRF 融合、重排、提示构建与生成、结构化输出与引用校验的 RAG 链路框架。 |
| AI / RAG 链路层 | 混合召回 | 结合 BGE-M3 向量检索与 PostgreSQL 全文检索召回候选片段。 |
| AI / RAG 链路层 | RRF 融合与重排 | 以 RRF 融合多路召回结果，按相似度与章节邻近性重排并取 top 5～8；可选 bge-reranker-v2-m3 重排。 |
| AI / RAG 链路层 | 提示构建与生成 | 提示只依据片段回答并标注片段编号，默认调用 DeepSeek 生成回答。 |
| AI / RAG 链路层 | 结构化输出与引用校验 | 输出答案 / 引用编号 / 引用原文 / 依据说明；校验不通过重生成一次，仍不通过则删除引用并提示“讲义未覆盖”。 |
| AI / RAG 链路层（模型服务） | DeepSeek | 默认大模型服务，通过 OpenAI 兼容接口调用。 |
| AI / RAG 链路层（模型服务） | BGE-M3 | 向量模型，生成 1024 维文本向量，用于向量召回与相似度计算。 |
| AI / RAG 链路层（模型服务） | bge-reranker-v2-m3 | 可选重排模型，用于对候选片段做重排。 |
| 数据层 | 本地工作区 | 在 Electron 本地保存原始讲义与解析中间结果，原始讲义默认不上传云端。 |
| 数据层 | Supabase PostgreSQL + pgvector | 云端数据库与向量检索：pgvector 向量（HNSW 索引）+ PostgreSQL 全文检索，承载按需同步的数据与业务数据。 |
| 数据层 | Supabase RLS + 请求级身份校验 | 通过行级安全策略与请求级身份校验限制数据访问范围。 |
| 数据层 | Supabase Vault / 系统凭据库 | 保存外部服务密钥，密钥不进代码与日志。 |
| 工程化 | 全栈 TypeScript | 桌面端、前端、后端统一使用 TypeScript，保持类型与术语一致。 |
| 工程化 | electron-builder | 桌面端应用打包与分发工具。 |
| 工程化 | 隐私与日志脱敏 | 日志脱敏，密钥不入代码与日志，配合本地优先的数据边界保障隐私。 |

## 主要调用与数据流

1. **界面交互**：教师 / 教研人员在前端页面（Next.js + Shadcn UI）操作；分析报告由 ECharts 渲染并支持导出。
2. **本地调用**：前端运行于 Electron 渲染进程，经**受控 IPC** 调用 Electron 主进程的本地文件选择、解析调度与缓存能力。
3. **本地解析与存储**：主进程调用 pdfjs-dist / mammoth / officeparser 解析讲义，形成结构树与带页码 / 字符区间的文本片段，保存在本地工作区；原始讲义不出本机。
4. **按需同步**：本地讲义与解析中间结果按需同步到后端 / Supabase（可关闭）；前端向后端发起业务 API 请求。
5. **后端编排与 AI/RAG**：NestJS + Zod 处理业务 API，经 LangChain.js 执行“混合召回 → RRF 融合 → 重排（可选）→ 生成 → 结构化输出与引用校验”，调用 DeepSeek、BGE-M3 与可选 bge-reranker-v2-m3；RAG 链路与 Supabase PostgreSQL + pgvector 交互完成向量 / 全文检索。
6. **数据访问与安全**：后端读写 Supabase 中的数据集、配置、评测记录、片段索引与报告数据，密钥经 Supabase Vault / 系统凭据库读取；Supabase RLS 与请求级身份校验共同约束访问。

## 留待详细设计

- Electron 与 NestJS 的部署形态与运行拓扑（NestJS 本地随桌面端启动或独立部署、通信协议、端口与鉴权方式）。
- 受控 IPC 的通道清单、消息格式、序列化方式与权限边界。
- 后端 API 契约：接口路径、请求 / 响应字段、错误码与 Zod schema 定义。
- Supabase 数据模型：表结构、字段、HNSW 与全文检索索引参数、RLS 策略与请求级身份校验实现。
- LangChain.js 链路实现细节：提示模板与提示词版本管理、查询改写、召回数量、RRF 参数、重排开关与 top-k、结构化输出解析、引用校验与重生成/降级逻辑。
- 模型服务的调用方式与运行位置（DeepSeek / BGE-M3 / bge-reranker-v2-m3 为云端接口或本地部署）及超时、重试、限流策略。
- 解析层各解析器的适配细节与异常处理（字体、表格、图片等元素的处理边界）。
- 本地工作区存储结构、缓存策略、同步范围与开关行为。
- 密钥存储方案选择（系统凭据库或 Supabase Vault）与日志脱敏字段清单。
- 仓库工程结构（包 / 模块划分、构建脚本、依赖版本）与 electron-builder 打包配置。
