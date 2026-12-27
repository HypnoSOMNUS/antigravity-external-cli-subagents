<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="antigravity-external-cli-subagents logo" />
</p>

<h1 align="center">antigravity-external-cli-subagents</h1>

<p align="center">
  <a href="https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents/actions/workflows/ci.yml"><img src="https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-Node.js%2018%2B%20stdlib%20only-brightgreen.svg" alt="Zero Dependencies" />
</p>

<p align="center">
  <b>中文</b> | <a href="README_EN.md">English</a>
</p>

> **Google Antigravity 外部 CLI 并行子代理编排插件（零 npm 依赖）**：让 Antigravity 主代理在做复杂工程、排查、代码审查或方案对比时，把可拆分任务**并行派发**给本机已安装的 **Codex CLI**、**DSH CLI** 以及 Antigravity 内置子代理，动态探测可用模型与推理深度，并自带单次安全回退。

---

## 核心特性

* **跨池并行 Fan-out 规则（`rules/AGENTS.md`）**：引导主代理主动把多模块调研、多维度审查（正确性 / 安全 / 性能）、备选方案对比拆成独立只读切片，在同一轮并行调度内置子代理 + `codex` + `dsh`，显著压缩总耗时。
* **零硬编码动态模型探测（`scripts/cli-subagent.mjs`）**：
  * **Codex CLI**：自动定位本机 `codex`（支持 Windows Store `OpenAI.Codex`、`CODEX_CLI_PATH` 环境变量与跨平台 `PATH`），调用 `codex debug models` 自动按优先级挑选最新旗舰模型与各档推理强度（`fast` / `standard` / `deep` / `highest`）。
  * **DSH CLI**：自动定位 `dsh`（支持 `DSH_CLI_PATH`、`PATH` 与 npm 全局包解析），调用 `dsh --profile headless --dump-config-schema` 动态识别轻量档（`fast`）与旗舰推理档（`highest`），通过临时 `--patch` 非破坏性覆写参数。
  * **智能指纹缓存**：6 小时 TTL 缓存，一旦本机 `config.toml`、`cordis.patch.yml` 或 CLI 版本变化自动失效（也可随时传 `--refresh` 强制重探）。
* **单次安全回退 & 默认只读护栏**：
  * 外部 CLI 默认全部以 **`read-only`** 模式运行，多个并行 worker 绝不会互相写坏工作区文件，由主代理统一汇总落盘；
  * 当自定义 API 代理或旧服务端拒绝 `-m` / `--effort` / `--patch` 覆写时，脚本自动回退到用户默认配置重试一次，不死循环重试。
* **零第三方依赖、跨平台兼容**：纯 Node.js（18+）内置模块实现，完整支持 **Windows / macOS / Linux**，用 `--prompt-file` 彻底规避多行文本与中文引号转义坑。

## 并行编排架构

```mermaid
flowchart LR
    PA["Antigravity 主代理<br/>(统筹 / 汇总 / 最终落盘)"] -->|"invoke_subagent"| AG["内置子代理<br/>research / self / browser"]
    PA -->|"run_command (异步并发)<br/>cli-subagent.mjs run codex"| CX["本地 Codex CLI<br/>read-only · 动态模型/深度"]
    PA -->|"run_command (异步并发)<br/>cli-subagent.mjs run dsh"| DSH["本地 DSH CLI<br/>read-only · 动态 Schema/Patch"]
    AG --> PA
    CX -->|"stdout / --out"| PA
    DSH -->|"stdout / --out"| PA
```

---

## 前置条件

* **Node.js 18+**（仅用标准库，无需 `npm install`）
* 本机已安装并登录 **Codex CLI** 和/或 **DSH CLI**（仅安装其中一个也可正常使用，未安装的工具会被 `resolve` 标记为 `available: false` 并由主代理优雅跳过）

---

## 快速安装

### Windows（PowerShell）

```powershell
git clone https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents.git
cd antigravity-external-cli-subagents
.\scripts\install.ps1
```

### macOS / Linux（Bash）

```bash
git clone https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents.git
cd antigravity-external-cli-subagents
bash scripts/install.sh
```

### 一键卸载（绝不动你的 `~/.codex` 或 `~/.dsh` 配置）

```powershell
# Windows
.\scripts\uninstall.ps1
```

```bash
# macOS / Linux
bash scripts/uninstall.sh
```

---

## 常用命令行速查

安装完成后，可直接测试动态探测与 `--dry-run`（零 LLM 消耗）：

```bash
# 查看本机探测到的 Codex / DSH 路径、模型目录和各档推荐配置
node ~/.gemini/config/plugins/external-cli-subagents/scripts/cli-subagent.mjs resolve --refresh

# 演练 Codex 参数拼装（不实际调用 API）
node ~/.gemini/config/plugins/external-cli-subagents/scripts/cli-subagent.mjs run codex --tier standard --dry-run

# 演练 DSH 参数拼装与临时 patch 内容
node ~/.gemini/config/plugins/external-cli-subagents/scripts/cli-subagent.mjs run dsh --tier highest --dry-run

# 实际运行只读分析任务并将结果写入文件
node ~/.gemini/config/plugins/external-cli-subagents/scripts/cli-subagent.mjs run codex --tier standard --cwd /path/to/repo --prompt-file prompt.txt --out result.md
```

### 可选环境变量覆盖

| 变量名 | 说明 |
| :--- | :--- |
| `CODEX_CLI_PATH` | 手动指定 `codex` 可执行文件路径（优先级最高） |
| `DSH_CLI_PATH` | 手动指定 `dsh` 可执行文件路径（优先级最高） |

---

## 运行单元测试

无需安装 Codex / DSH 或联网，直接用 Node.js 内置测试运行器验证：

```bash
node --test tests/cli-subagent.test.mjs
```

---

## 姊妹开源插件

* **🎙️ 多端实时流式语音 MCP 插件**：[hachimic-voice-mcp](https://github.com/HypnoSOMNUS/hachimic-voice-mcp) —— 零依赖多后端流式 TTS，支持 Antigravity / OpenAI Codex（App·IDE·CLI）/ DeepSeek DSH（本地 HachiMic 克隆、OpenAI 兼容接口与系统内置语音）
* **🔀 外部 CLI 并行子代理插件**：[antigravity-external-cli-subagents](https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents)（本仓库）

## 许可协议

代码采用 [MIT License](LICENSE) 开源。本插件为独立社区工具，与 OpenAI、DeepSeek 或 Google 无官方隶属关系。
