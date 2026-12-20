"""Document topics only. A signal is not evidence of a working configuration."""

from typing import Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

# Independent validation at the browser boundary. The contract test compares
# this vocabulary with the actual rules distributed to both editions.
LESSON_TERMS: dict[str, tuple[str, ...]] = {
    "1-1": (
        "业务角色",
        "业务边界",
    ),
    "1-2": (
        "分组与报文交换",
        "带宽与传输率",
        "信道复用",
        "差错控制",
    ),
    "1-3": (
        "OSI 与 TCP/IP 分层模型",
        "逐层封装",
    ),
    "1-4": (
        "双绞线与线序",
        "光纤介质",
        "网卡",
    ),
    "2-1": (
        "以太网帧",
        "以太网标准",
        "共享介质",
        "接入与汇聚",
    ),
    "2-2": (
        "子网掩码与同网段判断",
        "IP规划",
        "地址冲突",
    ),
    "2-3": (
        "MAC地址表",
        "交换机自学习",
    ),
    "2-4": (
        "ARP解析",
        "ICMP诊断",
        "IP数据报与分片",
    ),
    "2-5": (
        "TCP连接",
        "UDP传输",
        "应用端口",
    ),
    "3-1": (
        "Web服务器",
        "HTTP请求",
    ),
    "3-2": (
        "FTP服务",
        "FTP权限",
    ),
    "3-3": (
        "域名解析",
        "DNS记录",
        "DNS缓存与转发",
    ),
    "3-4": (
        "DHCP地址池",
        "DHCP",
        "租约与申请",
    ),
    "3-5": (
        "邮件服务器",
        "邮件收发协议",
    ),
    "4-1": (
        "无线接入点",
        "SSID 与无线认证",
    ),
    "4-2": (
        "无线路由器",
        "无线身份认证",
    ),
    "4-3": (
        "移动通信",
        "蓝牙组网",
    ),
    "5-1": (
        "三层交换与转发",
        "CLI命令模式",
    ),
    "5-2": (
        "路由口",
        "终端网关",
        "广播域",
    ),
    "5-3": (
        "VLAN",
        "Access",
        "Trunk",
        "SVI",
        "802.1Q",
        "单臂路由",
    ),
    "5-4": (
        "DHCP中继",
        "三层交换机 DHCP服务",
        "本机供址",
    ),
    "5-5": (
        "STP",
        "RSTP 快速生成树",
        "链路聚合",
        "LACP",
        "PAgP",
        "HSRP",
        "配置备份",
        "三层聚合",
        "主备切换",
        "启动配置",
    ),
    "6-1": (
        "直连路由",
        "静态路由",
        "默认路由",
    ),
    "6-2": (
        "路由汇总",
        "地址块切分",
    ),
    "6-3": (
        "RIP",
        "RIP / RIPv2",
        "跳数度量",
    ),
    "6-4": (
        "HDLC",
        "串行口互联",
        "广域网互联地址",
        "无类路由更新",
    ),
    "6-5": (
        "NAT",
        "静态NAT",
        "动态NAT",
        "PAT",
        "NAT匹配",
        "双重NAT",
    ),
    "X1": (
        "OSPF",
        "区域与邻接",
    ),
    "X2": ("标准ACL",),
    "X3": ("扩展ACL",),
    "X4": (
        "IPv6",
        "链路本地地址",
        "IPv6 EUI-64",
    ),
    "X5": (
        "IPv6地址",
        "SLAAC",
        "DHCPv6",
        "IPv6静态路由",
    ),
    "X6": (
        "IPv6路由",
        "IPv6路由 OSPFv3",
        "IPv6路由 RIPng",
        "IPv6前缀汇总",
    ),
    "X7": (
        "VPN组网",
        "SSL VPN",
    ),
    "X8": (
        "AAA",
        "远程登录",
        "IPSec保护策略",
    ),
    "X9": (
        "GRE",
        "隧道端点",
        "GRE over IPSec",
    ),
    "X10": (
        "IPSec",
        "VPN地址池",
        "IKE / ISAKMP",
    ),
}

_LOCATION = (
    r"^(?:表 ?[1-9][0-9]{0,3} ?· ?第 ?[1-9][0-9]{0,4} ?行"
    r"|第 ?[1-9][0-9]{0,5} ?[段页行]"
    r"|幻灯片 ?[1-9][0-9]{0,3} ?· ?对象 ?[1-9][0-9]{0,3}(?: ?· ?表行 ?[1-9][0-9]{0,3})?)$"
)


class LessonSignal(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    lesson: str = Field(min_length=2, max_length=3)
    term: str = Field(min_length=1, max_length=24)
    source: str = Field(max_length=72, pattern=_LOCATION)

    @model_validator(mode="after")
    def known_pair(self) -> Self:
        if self.term not in LESSON_TERMS.get(self.lesson, ()):
            raise ValueError("课件专题或术语不在允许范围内")
        return self
