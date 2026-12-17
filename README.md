# 网络问辩 · Network Defense AI

[![Tests](https://github.com/hrqz007/network-defense-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/hrqz007/network-defense-ai/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-147d72)](LICENSE)

**在自己的电脑上练习计算机网络项目答辩。** 带上一份设计方案、一张 Packet Tracer 拓扑截图，或让 AI 出一个新项目。模拟甲方会结合你的设计逐轮提问，听完回答再决定追问、核算参数或转到下一个考察点。课堂正式答辩和评分由教师组织。

## 下载 v2.2.2

| 使用场景 | 下载 | 入门 |
|---|---|---|
| 学生在自己的电脑上练习 | **[学生便携版 · Windows x64](https://github.com/hrqz007/network-defense-ai/releases/download/v2.2.2/NetworkDefenseAI-v2.2.2-Windows-x64.zip)** | 完整解压后双击“启动网络问辩.bat”。无需课程账号，记录保存在本机。[学生指南](docs/手册/00%20学生模拟答辩使用指南.pdf) |
| 教师组织在线预答辩，或学校自行部署 | **[在线部署版 · 含完整源码和已构建的网页](https://github.com/hrqz007/network-defense-ai/releases/download/v2.2.2/NetworkDefenseAI-v2.2.2-Online-Source.zip)** | Windows 本机演示可双击“启动在线预答辩演示.bat”。首次运行需 Python 3.12 或 uv。正式部署请看[部署说明](docs/在线预答辩和智能体.md) |

[版本说明](https://github.com/hrqz007/network-defense-ai/releases/tag/v2.2.2)　·　[SHA-256 校验值](https://github.com/hrqz007/network-defense-ai/releases/download/v2.2.2/SHA256SUMS.txt)　·　[80 个知识点与参考回答](docs/课程知识点与参考回答.md)

两个版本共用课程索引、选题和分层记忆，练习记录各自保存。在线版部署后，学生用教师分配的账号访问学校的网址，无需下载服务器软件。

## 用实验报告练习

在“考察范围”点 **实验报告专题** 可选择全部 27 个知识点。练习单次实验时，先清空已选项，按章节选择“实验8 · VLAN 与链路聚合”，点“全选当前”再确认。学生和教师都能这样操作。

例如选择 **R8b**，以“有线终端有租约，无线终端一直等不到地址”为现象。先解释哪台设备负责分配地址，再沿请求与回复路径找证据。智能体可根据解释继续追问中继地址和地址池的关系。反馈中可查看常见误区、验证方法和同类示范作答。教室模拟会在复盘时统一显示参考回答。

## 在线预答辩

教师在“课程与任务”里按班[导入账号](demo/在线账号模板.csv)。学生账号从创建时起默认有效 150 天，教师可为个人或全班调整。学生可以自选范围，也可以完成教师指定知识点和轮数的练习。

人工预答辩中，学生先交作品，教师按作品逐题提问。学生可使用个人 AI 讨论，再独立提交回答。教师可以逐题点评、退回补充或发布最终点评。私人讨论和草稿不会随回答提交。个人密钥由课程服务器转发给选定的服务商，应用不会将密钥写入数据库。

![在线预答辩演示，左侧查看教师问题与考察范围，右侧讨论并独立作答](docs/images/pre-defense.png)

本机演示可用普通窗口和隐私窗口分别登录教师与学生。正式环境请使用独立数据库和 HTTPS。详见[操作流程与智能体设计](docs/在线预答辩和智能体.md)。

## 学生便携版

![网络问辩首页，支持 AI 出项目、方案答辩和拓扑图答辩](docs/images/practice.png)

### 第一次练习

1. 解压完整的 Windows 便携包，双击 **启动网络问辩.bat**，保留启动窗口。无需另装 Python、Node.js 或本地模型。
2. 打开右上角 **AI 设置**，选择服务商，粘贴自己的 API Key 并保存。没有密钥时可点击 **免密钥体验示例流程**。示例使用固定规则，不能读图。
3. 选择一种练习方式。在“考察范围”里按章节、实验或专题选题，留空则按项目匹配。初次使用建议先试 **引导练习** 和 **3 轮**。选择 **教室模拟** 时，反馈会留到复盘阶段。可选 3、5、8 或 10 轮。

| 练习方式 | 从哪里开始 | 练习内容 |
| --- | --- | --- |
| AI 出项目 | 输入题目、选择方向，或留空 | 从业务需求出发解释网络规划和技术选择 |
| 方案答辩 | 上传 PDF、Word、PPT、Excel、文本或粘贴自己的设计 | 回到具体段落和图页，说明方案依据、风险和验收方法 |
| 拓扑图答辩 | Ctrl + V、拖放或上传最多三张截图 | 检查图上可见的设备和链路，针对业务路径、设计取舍和待验证项提问 |

例如，图上只画了一条上联时，怎样证明这条上联满足业务连续性要求？可以先描述受影响的终端，再用模拟器中的对照测试解释自己的判断。下图使用虚构拓扑和模拟响应展示操作。

![拓扑图答辩，左侧查看证据和点评，右侧逐轮作答](docs/images/topology.png)

**复盘**沿用文档内容 30%、完成情况 20%、技术含量 20%、团队合作 5%、答辩表现 25% 这五项自查维度，不生成课程成绩。可以打印、另存 PDF，或在“练习记录”继续、重做和删除。退出时在启动窗口按 Ctrl + C。

**从 2.0 升级**时，在同一个 Windows 用户下运行新版，在“练习记录”点击“继续练习”。如果旧版在准备问题时因格式或引用校验失败而暂停，新版会按已保存的材料和提纲整理本题，不重复请求模型。提交回答仍需对应服务商的密钥。

## 学生便携版的接入和隐私

| 预设 | 文本 | 图片 | 服务商接口文档 |
|---|---|---|---|
| DeepSeek | deepseek-flash | deepseek-flash | [图像理解](https://api-docs.deepseek.com/zh-cn/guides/vision/) |
| 通义千问 | qwen-plus | qwen3-vl-plus | [百炼兼容接口](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope) · [视觉理解](https://help.aliyun.com/zh/model-studio/vision) |
| Kimi | kimi-k3.1-pro | kimi-k3.1-pro | [K3.1 Pro](https://platform.kimi.com/docs/guide/kimi-k3-1-pro-quickstart) |
| 智谱 | glm-4.6v | glm-4.6v | [GLM-4.6V](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-4.6v) |
| OpenAI | gpt-4.1-mini | gpt-4.1-mini | [模型使用范围](https://developers.openai.com/api/docs/models/gpt-4.1-mini) |

学生版仅支持内置 HTTPS 地址，不接本机模型。通义千问默认使用百炼北京兼容入口，需要专属域名的账户另填业务空间 ID。可用模型受服务商、地域、余额和权限影响。所有提供商验证都使用模拟返回，未对真实模型或账单做承诺。

网页与后端只监听本机 127.0.0.1，默认从 8795 选择空闲端口。练习文本、所选图片、阶段记录与反馈以普通 SQLite 文件保存在当前系统用户的 %LOCALAPPDATA%\NetworkDefenseAI\practice\practice.sqlite3。不要把这个数据库一起打包。默认仅进程内保存密钥，选择记住后用 Windows 当前用户的 DPAPI 保护密钥。同一 Windows 账号下的程序和使用者共用此练习环境，公用机务必清除记录和密钥。教学包不含密钥、原始数据库、真实材料和本地模型。

主动测试连接、开始、提交回答、更正、继续线上练习、讨论本题和请求复盘等操作可能调用云端接口。材料中的文字可自行检查和删除，图片需要手工遮挡所有敏感信息。首次图像理解成功后保存结构化证据，后续答辩按证据提问，更正时发送文字。首步读图失败时手动重试或重开一场会重新发送图片。每轮可能包括多次请求。真实账单以供应商为准。

## 从源码运行

使用 Python 3.12、Node.js 24 和 npm。以下为 Windows PowerShell 命令，第一次安装需要联网。Windows 也可在安装开发工具后直接运行根目录的学生版启动脚本。

```powershell
git clone https://github.com/hrqz007/network-defense-ai.git
Set-Location network-defense-ai
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build:all
.\.venv\Scripts\python.exe -m app.practice_launch
```

在 macOS 或 Linux 下，创建虚拟环境后使用 `.venv/bin/python` 和 `npm` 执行对应步骤。Windows 上可以选择加密记住密钥，其他平台使用进程内密钥。

### 代码与测试

- 运行 `python scripts/check_agent_memory.py` 可复现 60 轮合成对话的长度对比、第 26 轮参数召回和纠错测试。[查看验证结果](docs/智能体记忆验证.json)。
- [智能体流程](docs/学生智能体.md) 说明阶段调度、工具核算和断点恢复。[调度器](app/coach.py) 决定当前考察点，[提问校验](app/questioning.py) 处理引用与异常返回，[服务商模块](app/providers.py) 提供预设。
- [提示词和结构约束](docs/学生版提示词和响应约束.json) 与 [OpenAPI](docs/学生版接口.json) 由 `scripts/export_studio.py` 导出。页面从 `frontend/src/practice.tsx` 进入。
- 在虚拟环境执行 `python -m pytest -q`。测试使用临时目录、虚构材料和模拟响应，无需 API Key。可选浏览器测试需要 Playwright、Chromium 和 httpx，执行 `python tests/browser_practice.py`。
- Windows x64 便携包需要可分发的 CPython 3.12 和 uv。完成前端构建后，在虚拟环境执行 `python scripts/prepare_runtime.py artifacts/runtime` 创建全新运行目录，再执行 `python scripts/package_student.py artifacts/runtime artifacts/NetworkDefenseAI-Windows-x64.zip`。
- 课程管理版的前端由 `frontend/src/main.tsx` 加载 `prep.tsx`。在线预答辩与便携版共用 `app/coach.py`、`app/syllabus.py` 和 `app/tutor.py`。运行 `python tests/browser_prep.py` 可联测两个角色。更新课程后用 `python scripts/export_course.py` 重新生成例题手册。
- [独立课程管理版](课程管理版说明.md) 保留原课程管理、教学评阅、Docker 和研究分析代码，入口为“启动教师管理演示.bat”。学生便携包不包含课程管理服务。

## 版权声明与开源许可

Copyright (c) 2026 包头师范学院-人工智能科研虚拟教研室、计算机网络课程教学团队

本项目原创代码和原创资料采用 [MIT 许可证](LICENSE)。随包软件保留各自的授权和版权声明，详见[第三方软件声明](THIRD_PARTY_NOTICES.md)。反馈问题时请使用虚构案例，避免上传真实密钥、练习数据库、学号或校内网络配置。
