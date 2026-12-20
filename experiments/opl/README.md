# 网络问辩 · OpenPacketLab 后台仿真验证原型 0.1.0

## 如何试用

1. 将 Windows x64 压缩包完整解压到有写入权限的文件夹。双击“启动仿真.cmd”选择 .pkt，或拖一份 .pkt 到该文件。一次最多 8 MB、512 台设备、512 条连线。运行时无需安装 Node 或填写 API 密钥。
2. 等待本机完成。浏览器打开本地 HTML，reports 目录保留同名 HTML 和 JSON。没有自动打开时可在该目录查看。macOS/Linux 可使用 Node 24 运行 node workflow.cjs 文件路径。
3. 先比较“设备”“连线”和导入报错。再看路由来源、DHCP 绑定及 NAT 测试。只有在附加假设下成立的结果不可作为原作品已经成功的证明。展开报告中的脱敏路由明细，可跨阶段核对网段代号 N、下一跳代号 H、模拟出接口、管理距离与度量值。独立仿真未保留 OSPF 外部子类型。每阶段最多显示 2048 条路由、16 个 DHCP 样本。命令行读取的设备代号按工程中设备的顺序重新生成，可能与其他软件编号不同。

本原型独立于网络问辩正式版。仅在内存中运行虚拟网络，原文件保持只读。不会自动操作 Cisco 软件，不访问真实网络，不调用语言模型。结果不应直接用于评分。在线部署前仍需配置服务隔离、认证、按用户限流与任务配额。

## 后台接口

- 无界面方式为启动 node workflow.cjs --stdio，将一份工程作为二进制标准输入。成功返回一个 UTF-8 JSON，不写报告文件。失败返回非零状态。Windows 便携包可直接使用 runtime 下的 node.exe。
- 在 Python 3.10+ 中从 agent_tool 导入 simulate_background，调用 result = await simulate_background(pkt_bytes)。同步方式为 simulate_project(pkt_bytes)。一次调用绑定一份工程的 SHA-256，独立子进程在限额内执行。调用者应先完成课程权限与材料所有权检查。
- teaching_evidence(result) 返回供答辩智能体使用的摘要。命令、路径、原始配置、设备原名、原始 IP 与学生文件不需要交给模型。仅在得到用户授权后向其配置的服务发送必要内容。示例使用内置工具调度，无需外部模型。
- 对照工具 compare.py 可在本地核对 Packet Tracer 摘录。通过 worker.cjs 的标准输入分别选 native、mapped、hypothesis 取得内部记录。内部记录含地址，只用于本机比较。compare_routes(record, sha256, "pt6", txt) 要求前缀展开且每条等价路由各占一行。compare_leases(record, sha256, server_id, ips) 按服务端与地址集合比较，不核对设备 MAC 归属。内部 ptN 从 0 开始，需按工程映射表先确认对象。

## 如何阅读结果

- 原样导入直接使用上游导入器。按存档适配只在副本内读取可核对的信息，例如串口 DCE 端、能唯一匹配地址与掩码的有电接口、VLAN 数据、交换机的基本 DHCP 池。隔离无法识别的接口配置段，并过滤与已有 OSPF 通告完全相同的重复实例，防止同一通告不断触发刷新。复杂池选项、无线和特殊模块仍可能缺失。未显式配置的服务可能沿用上游默认值。
- 附加假设按需启用。对不兼容的交换机铜缆尝试自动交叉。仅为两端静态 on、接线完整、同网段且有明确地址的三层聚合选择一根等效链路，保留两端逻辑接口地址。对于有明确 DHCP 客户端条目、唯一的匹配有线端口、已接线且 IP 留空的主机，试验自动取址。该阶段用于定位差异，不能替代主备、聚合、带宽或切换验收。
- 每次试验新建网络，默认推进 240 秒虚拟时间。检查 45、120、180 和 240 秒的路由表。末三次相同仅表示采样稳定。上限为 165000 个推进事件，另有限时服务探针和每阶段 24 秒进程超时。若实际触发限制，会标识未完成。
- DHCP 在终端和实际应答端按租约、客户端标识和地址核对，不能用静态 IP 代替。NAT 使用工程中的虚拟端点发起 ICMP 和可选 HTTP，分别观察源地址变化、对应转换记录与返回结果。最多 6 个探针，每台路由器至多试 3 个来源。测试成功不能覆盖未测业务，默认网页不会证明学生网站正确。
- HSRP 仅作静态推断。候选节点依据配置优先级和抢占条件。未模拟 Hello、计时器、主备选举、接口跟踪或断电接管。聚合仅核对成员配置、协商方式和连线，原引擎的回显会丢失模式。不同设备的聚合组号不必相同。

## 开发复现

使用 Node 24 和 Git。在独立目录放入本目录源码。上游版本见 [OpenPacketLab 固定提交](https://github.com/Lin8x/OpenPacketLab/tree/38aff47724178091911491c5fc2221f8007c941c)。首次准备开发环境需联网，运行便携包无需联网。

```text
git clone https://github.com/Lin8x/OpenPacketLab.git upstream
git -C upstream checkout --detach 38aff47724178091911491c5fc2221f8007c941c
npm ci --ignore-scripts
node build.cjs
node --test bridge.test.cjs services.test.cjs redundancy.test.cjs
python -m unittest test_compare
node worker.cjs capabilities
```

构建只读取固定提交的引擎与导入器。上游保留 Apache-2.0 许可证与 NOTICE，运行时保留 Node.js 原许可证。本项目自研文件采用 [MITNC-1.0](../../LICENSE)。未分发 Cisco 软件或学生作品。

Copyright (c) 2026 包头师范学院-人工智能科研虚拟教研室、计算机网络课程教学团队