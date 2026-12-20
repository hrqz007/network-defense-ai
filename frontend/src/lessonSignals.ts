/** The report stays local. Rules emit only a lesson/term pair and a safe
 * position, never the match text. A topic mention does not prove success. */
export type LessonSignal = { lesson: string; term: string; source: string };

export const lessonRules: Record<string, readonly [string, RegExp][]> = {
  "1-1": [
    [
      "业务角色",
      /(?:客户(?:机|端)|浏览器)\s*[和与/、-]?\s*服务器(?:模式|结构|架构)|\b[BC]\s*\/\s*S\b.{0,8}(?:模式|结构|架构)|对等网络/i,
    ],
    [
      "业务边界",
      /(?:局域网|城域网)(?:与|和|、|到|接入|连接)(?:广域网|城域网)|(?:园区|校园|企业|医院|办公|有线|无线)局域网.{0,10}(?:组成|覆盖|划分|互联|连接)/i,
    ],
  ],
  "1-2": [
    ["分组与报文交换", /(?:分组|报文)交换|存储转发.{0,8}分组/i],
    [
      "带宽与传输率",
      /(?:带宽|吞吐量|传输速率|信道容量).{0,16}(?:并发|峰值|余量|瓶颈|[0-9]\s*[KMG](?:b|bit|兆)?|兆比特|千兆|百兆)|(?:并发|峰值|瓶颈|[0-9]\s*[KMG]b).{0,14}(?:带宽|吞吐量|传输速率)/i,
    ],
    [
      "信道复用",
      /(?:频分|波分|时分|码分)(?:多路)?复用|\b(?:FDM|WDM|TDM|CDMA)\b/i,
    ],
    [
      "差错控制",
      /循环冗余校验|奇偶校验|差错控制|停等协议|\bCRC\b.{0,6}(?:校验|检测)/i,
    ],
  ],
  "1-3": [
    [
      "OSI 与 TCP/IP 分层模型",
      /\bOSI\b.{0,10}(?:七层|7层|参考模型|模型|分层)|TCP\s*\/\s*IP\s*(?:四层|五层|分层|模型|协议栈|体系结构)/i,
    ],
    [
      "逐层封装",
      /(?:逐层|分层|协议栈|数据包|网络层|链路层).{0,8}(?:解封装|封装)|封装.{0,6}解封/i,
    ],
  ],
  "1-4": [
    ["双绞线与线序", /双绞线|直通线|交叉线|RJ[- ]?45\b|\bT?568[AB]\b/i],
    [
      "光纤介质",
      /(?:单模|多模)光纤|光纤.{0,14}(?:链路|布线|上联|主干|传输|连接|距离|模块)|(?:采用|使用|部署|主干|连接|铺设).{0,8}光纤/i,
    ],
    [
      "网卡",
      /(?:独立|集成|无线|以太网|千兆)网卡|网卡.{0,8}(?:驱动|速率|接口)/i,
    ],
  ],
  "2-1": [
    ["以太网帧", /以太网帧|帧(?:长度|结构|校验序列)|\bFCS\b/i],
    [
      "以太网标准",
      /(?:万兆|千兆|百兆|快速)以太网|\b(?:10|100|1000|10G)BASE[- ]?[A-Z0-9]+\b|\b802\.3(?:[a-z]+)?\b/i,
    ],
    [
      "共享介质",
      /CSMA\s*\/\s*CD|载波侦听|冲突检测|(?:以太网|交换机|端口).{0,12}(?:全|半)双工/i,
    ],
    [
      "接入与汇聚",
      /(?:核心层|汇聚层|接入层).{0,22}(?:接入层|汇聚层|核心层|交换机|上联|下联|承载)/i,
    ],
  ],
  "2-2": [
    [
      "子网掩码与同网段判断",
      /子网掩码|子网划分|划分.{0,8}子网|\b(?:CIDR|VLSM)\b|(?:网段|网关|地址|VLAN).{0,15}(?:\d{1,3}\.){3}\d{1,3}\s*\/\d{1,2}/i,
    ],
    [
      "IP规划",
      /(?:\bIP(?:v?4)?|私有|公网|内网|主机)地址.{0,6}(?:规划|分配|范围|冲突)|私有网段|\bipconfig\b/i,
    ],
    ["地址冲突", /(?:IP|地址|静态IP).{0,6}(?:冲突|重复)|重复地址/i],
  ],
  "2-3": [
    [
      "MAC地址表",
      /\bMAC\s*(?:地址)?表|\b(?:show\s+)?mac[ -]address-table\b|(?:学习|老化|泛洪).{0,8}\bMAC\b/i,
    ],
    [
      "交换机自学习",
      /(?:交换机|二层).{0,12}(?:泛洪|未知单播|源MAC|目的MAC|学习转发)|集线器.{0,10}(?:广播|组网|冲突域)/i,
    ],
  ],
  "2-4": [
    ["ARP解析", /\bARP\b|地址解析协议/i],
    [
      "ICMP诊断",
      /\bICMP(?:v4)?\b|\b(?:ping|tracert|traceroute)\s+(?:\d|[a-z]+\.)|(?:使用|通过|执行)\s*ping\b|\bping\b.{0,10}(?:超时|连通|可达|丢包|测试|网关)/i,
    ],
    [
      "IP数据报与分片",
      /\bIP(?:v?4)?数据报|路径\s*MTU|\bTTL\b.{0,8}(?:超时|减|跳)|(?:数据报|IP包).{0,10}(?:分片|重组)/i,
    ],
  ],
  "2-5": [
    [
      "TCP连接",
      /三次握手|四次挥手|\bTCP\b.{0,12}(?:连接|重传|握手|流量控制|拥塞控制|窗口|可靠)/i,
    ],
    [
      "UDP传输",
      /\bUDP\b.{0,12}(?:数据报|传输|无连接|实时|协议)|(?:使用|采用|基于)\s*UDP\b/i,
    ],
    [
      "应用端口",
      /套接字|\b(?:TCP|UDP)\s*(?:端口|[:/]\s*\d+)|端口号.{0,10}(?:服务|进程|应用)/i,
    ],
  ],
  "3-1": [
    [
      "Web服务器",
      /\bWeb\s*(?:服务器|服务|站点|页面|网页)|网站(?:服务器|访问)|网页(?:访问|服务)|(?:访问|搭建|部署|开启)\s*(?:Web|网站|网页)/i,
    ],
    [
      "HTTP请求",
      /\bHTTPS?\b.{0,8}(?:请求|响应|报文|协议|访问|服务|端口)|(?:通过|开启|启用|使用)\s*HTTPS?\b|\bURL\b.{0,8}(?:访问|路径|地址)/i,
    ],
  ],
  "3-2": [
    [
      "FTP服务",
      /\bFTP\b.{0,12}(?:服务|协议|连接|传输|登录|下载|上传)|(?:访问|配置|启用|测试|使用)\s*FTP\b/i,
    ],
    ["FTP权限", /\bFTP\b.{0,25}(?:权限|只读|读写|写入|删除|目录)/i],
  ],
  "3-3": [
    [
      "域名解析",
      /域名(?:服务|解析|系统)|\bDNS\b.{0,10}(?:服务|解析|查询|配置|协议)|(?:配置|部署|测试|启用)\s*DNS\b|\bnslookup\b/i,
    ],
    [
      "DNS记录",
      /\b(?:CNAME|AAAA|A|MX)\s*记录|\bDNS\b.{0,10}(?:记录|别名|域名库)/i,
    ],
    ["DNS缓存与转发", /(?:域名|DNS).{0,8}(?:缓存|转发|递归|迭代)/i],
  ],
  "3-4": [
    [
      "DHCP地址池",
      /\bDHCP\b.{0,8}地址池|\bip dhcp (?:pool|excluded-address)\b/i,
    ],
    [
      "DHCP",
      /\bDHCP\b(?!\s*(?:中继|Relay)).{0,9}(?:服务器|服务|分配|配置|启用|获取|下发)|(?:配置|部署|使用|启用)\s*DHCP\b(?!\s*(?:中继|Relay))/i,
    ],
    [
      "租约与申请",
      /\b(?:DORA|DHCPDISCOVER|DHCPOFFER|DHCPREQUEST|DHCPACK)\b|(?:DHCP|地址).{0,9}(?:租约|续租|释放|租期)|\bipconfig\s+\/(?:renew|release)\b/i,
    ],
  ],
  "3-5": [
    [
      "邮件服务器",
      /(?:电子)?邮件(?:服务|收发|客户端)|(?:收发|发送|接收)邮件|\bE-?mail\b.{0,6}(?:服务|配置)/i,
    ],
    ["邮件收发协议", /\b(?:SMTP|POP3)\b/i],
  ],
  "4-1": [
    [
      "无线接入点",
      /无线接入点|\bAccess[ -]?Point\b|(?:部署|设置|布置|连接|配置|接入|无线|安装)\s*AP\b|\bAP\b.{0,8}(?:接入|覆盖|部署|漫游|信道|位置)/i,
    ],
    [
      "SSID 与无线认证",
      /\b(?:SSID|WPA[23]?(?:[- ]PSK)?|WEP)\b|无线.{0,8}(?:认证|加密)|802\.11[a-z]*\b/i,
    ],
  ],
  "4-2": [
    [
      "无线路由器",
      /无线路由器|家庭路由器|(?:WAN口|WAN接口).{0,16}(?:LAN口|LAN接口)/i,
    ],
    ["无线身份认证", /(?:禁用|关闭|隐藏)\s*SSID|MAC\s*地址过滤|防蹭网/i],
  ],
  "4-3": [
    [
      "移动通信",
      /移动通信(?:交换中心|网络|网)|(?:蜂窝|移动|[45]G)基站|基站.{0,12}(?:移动|覆盖|蜂窝)/i,
    ],
    ["蓝牙组网", /蓝牙.{0,10}(?:配对|传输|组网|连接|通信)/i],
  ],
  "5-1": [
    [
      "三层交换与转发",
      /\bip routing\b|三层(?:交换|转发).{0,12}(?:路由|交换原理|互通|通信|转发|多子网|跨网段|启用|配置)|(?:实现|启用|通过|配置|利用).{0,10}三层交换/i,
    ],
    [
      "CLI命令模式",
      /特权模式|全局配置模式|用户模式.{0,8}命令|\bconfigure terminal\b|\bconsole\b.{0,8}(?:控制台|连接|配置)/i,
    ],
  ],
  "5-2": [
    [
      "路由口",
      /\bno switchport(?=\s*(?:$|[!;。]))|(?:配置|建立|创建|设置|改成|改为|开启|启用).{0,12}(?:路由口|路由接口|三层物理接口|三层口)|(?:路由口|三层物理接口).{0,12}(?:地址|网段|配置|互联)/i,
    ],
    [
      "终端网关",
      /(?:默认网关|网关地址).{0,18}(?:转发|外网|其他网段|跨网段|异网段)|(?:不同网段|跨网段).{0,16}网关/i,
    ],
    ["广播域", /(?:隔离|划分|限制|分隔).{0,12}广播域/i],
  ],
  "5-3": [
    [
      "VLAN",
      /\bVLAN\s*\d{1,4}\b|(?:划分|分配|绑定|创建|配置|加入|跨|不同)\s*(?:多个|不同的)?\s*VLAN\b|\bVLAN\b.{0,12}(?:划分|隔离|广播域|互通|通信|配置)/i,
    ],
    [
      "Access",
      /\bswitchport (?:mode )?access\b|\bAccess\s*(?:口|端口|链路|模式)|端口.{0,8}\bAccess\b/i,
    ],
    ["Trunk", /\bTrunk\b|中继链路.{0,8}VLAN/i],
    [
      "SVI",
      /\bSVI\b|(?:interface|int)\s+vlan\s*\d+|\bVLAN\s*\d*\s*(?:虚拟接口|三层接口|接口)/i,
    ],
    ["802.1Q", /\b(?:802\.1Q|dot1q)\b/i],
    ["单臂路由", /单臂路由/i],
  ],
  "5-4": [
    [
      "DHCP中继",
      /\bip helper-address\b|\bDHCP\s*(?:中继|Relay\b)|\bDHCP\b.{0,12}(?:中继|跨网段|跨子网)|(?:跨网段|跨子网|中继代理).{0,14}\bDHCP\b/i,
    ],
    [
      "三层交换机 DHCP服务",
      /三层交换机.{0,18}(?:DHCP服务|DHCP地址池)|(?:DHCP服务|DHCP地址池).{0,18}三层交换机/i,
    ],
    ["本机供址", /\bip dhcp (?:pool|excluded-address)\b/i],
  ],
  "5-5": [
    ["STP", /\b(?:STP|PVST|MSTP)\b|生成树|根桥|\bspanning-tree\b/i],
    ["RSTP 快速生成树", /\bRSTP\b|快速生成树|\brapid-pvst\b/i],
    [
      "链路聚合",
      /链路聚合|聚合链路|聚合端口|端口聚合|以太通道|\bEtherChannel\b|\b(?:channel-group|port-channel)\s*\d+/i,
    ],
    ["LACP", /\bLACP\b|\bchannel-group \d+ mode (?:active|passive)\b/i],
    ["PAgP", /\bPAgP\b|\bchannel-group \d+ mode (?:desirable|auto)\b/i],
    [
      "HSRP",
      /\bHSRP\b|热备份路由(?:器)?协议|\bstandby (?:\d+ )?(?:ip|priority|preempt|track|version|brief)\b/i,
    ],
    [
      "配置备份",
      /(?:备份|导出|恢复).{0,8}(?:配置文件|交换机配置|路由器配置)|(?:配置文件|运行配置).{0,12}(?:备份|导出|保存|还原)|\bcopy running-config\b/i,
    ],
    ["三层聚合", /三层(?:链路)?聚合|三层通道|路由聚合口/i],
    ["主备切换", /主备(?:切换|接管)|\bstandby (?:\d+ )?(?:track|preempt)\b/i],
    ["启动配置", /\bstartup-config\b|启动配置/i],
  ],
  "6-1": [
    [
      "直连路由",
      /直连(?:路由|网段)|路由表.{0,15}(?:直连|下一跳|回程)|\bshow ip route\b/i,
    ],
    ["静态路由", /静态路由|\bip route\s+(?!0\.0\.0\.0 )\d/i],
    ["默认路由", /(?:默认|缺省)路由|\bip route 0\.0\.0\.0 0\.0\.0\.0\b/i],
  ],
  "6-2": [
    [
      "路由汇总",
      /路由(?:汇总|聚合)|(?:汇总|聚合)路由|超网(?:划分|汇总)|\b(?:summary-address|ip summary-address)\b/i,
    ],
    [
      "地址块切分",
      /(?:地址|CIDR|按需)切块|连续(?:地址块|网段).{0,8}(?:聚合|汇总)/i,
    ],
  ],
  "6-3": [
    ["RIP", /\bRIP(?:v1)?\b|路由信息协议/i],
    ["RIP / RIPv2", /\bRIP\s*(?:v|version\s*)?2\b|\bRIP\s*第?2版/i],
    [
      "跳数度量",
      /(?:RIP|距离向量).{0,20}(?:跳数|16跳|15跳|水平分割)|(?:跳数|水平分割).{0,12}RIP/i,
    ],
  ],
  "6-4": [
    ["HDLC", /\bHDLC\b/i],
    [
      "串行口互联",
      /\b(?:DCE|DTE)\b|\bclock rate \d+|串行(?:接口|链路|线路)|串口.{0,10}(?:连接|互联|时钟|链路)|\b(?:interface|int)\s+serial\s*\d/i,
    ],
    [
      "广域网互联地址",
      /(?:互联地址|点到点|广域网).{0,12}(?:地址块|\/30|\/31|子网|网段)/i,
    ],
    [
      "无类路由更新",
      /(?:RIP|RIPv2).{0,12}(?:自动汇总|不连续子网|变长掩码)|\bno auto-summary\b/i,
    ],
  ],
  "6-5": [
    ["NAT", /\bNAT\b|网络地址转换|源地址转换/i],
    [
      "静态NAT",
      /静态\s*NAT\b|\bNAT\s*静态|\bip nat (?:inside|outside) source static\b/i,
    ],
    ["动态NAT", /动态\s*NAT\b|\bNAT\s*(?:动态|地址池)|\bip nat pool\b/i],
    [
      "PAT",
      /\b(?:NAPT|PAT)\b|端口(?:地址转换|多路复用|NAT)|\bip nat .{0,110}\boverload\b/i,
    ],
    [
      "NAT匹配",
      /\bNAT\b.{0,18}(?:ACL|访问控制列表)|(?:ACL|访问控制列表).{0,18}\bNAT\b|\bip nat inside source list\b/i,
    ],
    ["双重NAT", /双重NAT|两次NAT|无线.{0,10}NAT/i],
  ],
  X1: [
    ["OSPF", /\bOSPF(?:v2)?\b|开放式最短路径优先/i],
    [
      "区域与邻接",
      /\bOSPF(?:v2)?\b.{0,24}(?:区域|邻居|邻接|开销|cost|area|骨干)|\bnetwork [\d.]+ [\d.]+ area [\d.]+|\bshow ip ospf neighbor\b/i,
    ],
  ],
  X2: [
    [
      "标准ACL",
      /标准\s*(?:ACL\b|访问控制列表)|\bip access-list standard\b|\baccess-list (?:[1-9]\d?|1[3-9]\d{2}) (?:permit|deny)\b|(?:\bACL\b|访问控制列表).{0,8}(?:只|仅)(?:允许|匹配|检查|针对|根据|按|基于|过滤){1,2}源(?:IP)?地址(?!和|与|、)/i,
    ],
  ],
  X3: [
    [
      "扩展ACL",
      /扩展\s*(?:ACL\b|访问控制列表)|\bip access-list extended\b|\baccess-list (?:1\d\d|2[0-6]\d\d) (?:permit|deny)\b|(?:\bACL\b|访问控制列表).{0,15}(?:按|匹配|依据|根据|过滤|拒绝|禁止|允许).{0,12}(?:目的地址|目的IP|目标地址|目标IP|目标端口|目的端口|协议类型|TCP\s*端口|UDP\s*端口|TCP\s*\d|UDP\s*\d)/i,
    ],
  ],
  X4: [
    [
      "IPv6",
      /\bIPv6\b.{0,15}(?:地址|报头|数据报|前缀|缩写|简写|单播|组播|任播|双栈)|双栈.{0,8}IPv6/i,
    ],
    ["链路本地地址", /链路本地地址|链路局部地址|FE80::|link-local\b/i],
    ["IPv6 EUI-64", /\bEUI[- ]?64\b/i],
  ],
  X5: [
    [
      "IPv6地址",
      /(?:配置|分配|启用|推送|获取|设置).{0,7}IPv6(?:地址|前缀)|\bIPv6\s*地址.{0,8}(?:配置|分配|获取)|\bipv6 (?:address |enable\b|unicast-routing\b)|全球单播地址/i,
    ],
    ["SLAAC", /\bSLAAC\b|无状态(?:地址)?自动配置|路由器通告/i],
    ["DHCPv6", /\bDHCPv6\b|\bipv6 dhcp\b|前缀委派/i],
    ["IPv6静态路由", /\bipv6 route\b|\bIPv6\s*静态路由/i],
  ],
  X6: [
    [
      "IPv6路由",
      /\bIPv6\b.{0,13}(?:静态路由|路由聚合|路由汇总|多子网|跨子网|默认路由)|\bipv6 route\b|(?:多子网|静态路由).{0,10}IPv6/i,
    ],
    ["IPv6路由 OSPFv3", /\bOSPFv3\b|\bipv6 (?:router )?ospf\b/i],
    ["IPv6路由 RIPng", /\bRIPng\b|\bipv6 (?:router )?rip\b/i],
    ["IPv6前缀汇总", /\bIPv6\b.{0,14}(?:聚合|汇总|汇聚路由)/i],
  ],
  X7: [
    [
      "VPN组网",
      /\bVPN\b.{0,16}(?:互联|站点|访问|远程|接入|通信|连接|隧道)|(?:配置|部署|使用|采用|建立|搭建|远程|站点间)\s*VPN\b|虚拟专用网/i,
    ],
    ["SSL VPN", /\bSSL[- ]?VPN\b/i],
  ],
  X8: [
    [
      "AAA",
      /\b(?:AAA|RADIUS|TACACS)\b|认证.{0,5}授权.{0,5}(?:计费|记账|审计)/i,
    ],
    [
      "远程登录",
      /\b(?:SSH|Telnet)\b.{0,15}(?:远程|登录|管理|访问)|远程.{0,10}\b(?:SSH|Telnet)\b|\bline vty \d+|\btransport input (?:ssh|telnet)\b/i,
    ],
    [
      "IPSec保护策略",
      /(?:IPSec|加密).{0,10}(?:感兴趣流|保护策略|保护链路|加密范围)/i,
    ],
  ],
  X9: [
    ["GRE", /\bGRE\b|\btunnel mode gre\b|通用路由封装/i],
    [
      "隧道端点",
      /\btunnel (?:source|destination)\b|(?:GRE|隧道).{0,14}(?:源地址|目的地址|隧道端点)/i,
    ],
    ["GRE over IPSec", /\bGRE\s*(?:over|通过|结合)\s*IPSec\b/i],
  ],
  X10: [
    ["IPSec", /\bIP[ -]?Sec\b|\bcrypto (?:map|ipsec)\b/i],
    [
      "VPN地址池",
      /(?:IPSec|VPN).{0,10}(?:地址池|客户端|远程接入)|\bip local pool\b/i,
    ],
    [
      "IKE / ISAKMP",
      /\b(?:IKE(?:v[12])?|ISAKMP)\b|密钥交换.{0,10}(?:阶段|协商|策略)/i,
    ],
  ],
};

const locationPattern =
  /^(?:表 ?[1-9][0-9]{0,3} ?· ?第 ?[1-9][0-9]{0,4} ?行|第 ?[1-9][0-9]{0,5} ?[段页行]|幻灯片 ?[1-9][0-9]{0,3} ?· ?对象 ?[1-9][0-9]{0,3}(?: ?· ?表行 ?[1-9][0-9]{0,3})?)$/;
const skip =
  /免责声明|版权声明|承诺书|学术诚信|原创性声明|参考文献|仅供参考|仅供学习|不得转载|不代表|目录\s*[:：]|目\s*录$|图表清单|章节索引|关键词\s*[:：]|教学要求|课程要求|示例命令|未(?:使用|配置|采用|部署|涉及)|不(?:使用|采用|配置|涉及|包含|启用)|(?:姓名|学号|邮箱|用户名|签名|联系方式|密码|密钥)\s*[:：=]|\.{3,}|…{2,}|·{3,}/;
const command =
  /(?:^|[#>]\s*)(?:ip (?:routing|route|helper-address|dhcp|nat|ospf|access-list)|router (?:rip|ospf)|show |access-list |ipv6 |(?:interface|int)\s+(?:vlan|serial|tunnel)|(?:no )?switchport|standby |crypto |tunnel |channel-group |line vty|encapsulation |transport input|aaa |spanning-tree|ping |tracert |traceroute |ipconfig|nslookup |copy running-config|clock rate |configure terminal)/i;
const technical =
  /采用|配置|划分|使用|部署|启用|承担|设置|实现|分配|建立|搭建|测试|验证|访问|转发|过滤|控制|通过|检查|执行|查看|规划|完成|发现|开启|拒绝|允许|组建|连接|切换|接入|选择|隔离|阻止|计算|提供|工作在|避免|位于|可以|用于|确保|禁用|关闭|负责|运行|保存|限制|降低|达到|选用|选取|绑定|通信|分组|发送|交换|传输|学习|封装|丢弃|汇总|保护|主备|下发|故障|成功|失败|异常|自动|手动|检测|申请|联通|互通|地址池|丢包|超时|生效|收敛|开销|查询|设置为|处于|指定|禁止|保障|对比|需要|支持|封锁|本项目|本设计|本网络|我(?:们)?(?:在|将|用|把)|\d{1,3}\.\d{1,3}\.|(?:[0-9]{1,4}\s*(?:[GMTK]b|兆|个|台|条))|(?:VLAN|Area|SSID|Port-channel|TCP|UDP)\s*[=:]?\s*[0-9]/i;

function quality(s: string) {
  if (s.length < 4 || skip.test(s)) return 0;
  if (command.test(s)) return 3;
  // A heading, a copy of the course contents or a keyword list is not a claim.
  if (/^(?:第.{1,7}[章节讲]|目录|参考资料|(?:图|表)\s*\d)/.test(s)) return 0;
  if (
    /^(?:\d+(?:[.-]\d+)*\s*[\s、.)]?|[一二三四五六七八九十]+[、.])/.test(s) &&
    s.length < 42 &&
    !/[，,。:：=]|采用|使用|配置了|实现了|通过|启用|建立|拒绝|允许/.test(s)
  )
    return 0;
  if (
    s.length < 22 &&
    /(?:协议|配置|设计|方案|概述|原理|服务|实验|技术|规划|分析|说明|需求|过程|步骤|测试|示例|清单|应用|部署)(?:\s*\d{1,3})?$/.test(
      s,
    ) &&
    !/采用|开启|使用|部署了|配置了|启用|本项目|通过|进行|完成|提供|实现|测试了|在.{1,8}上/.test(
      s,
    )
  )
    return 0;
  if (
    s.length < 10 &&
    !/\d|采用|使用|启用|配置|测试|部署|关闭|通过|开启|自动|过滤|分配|禁止|允许|隔离|限制|互通|运行|转发|指定|计算|选择|查看|检测|发送|检查/.test(
      s,
    )
  )
    return 0;
  return technical.test(s) ? 2 : 0;
}

const topics = Object.entries(lessonRules).flatMap(([lesson, rules]) =>
  rules.map(([term, pattern]) => ({ lesson, term, pattern })),
);

export function lessonSignals(text: string): LessonSignal[] {
  const chosen = new Map<string, { item: LessonSignal; rank: number }>();
  for (const [index, row] of text.slice(0, 220000).split(/\r?\n/).entries()) {
    const mark = /^【([^】]{1,80})】\s*(.*)$/.exec(row.trim());
    const loc = (mark?.[1] || "").replace(/\s+/g, " ");
    const source = locationPattern.test(loc)
      ? loc
      : "第 " + (index + 1) + " 行";
    const line = (mark?.[2] ?? row).normalize("NFKC").trim();
    if (
      /^(?:目\s*录|(?:本[文报告材料]{1,3})?免责声明|版权声明|参考文献|关键[字词]|术语表|附录目录)|\t\s*\d{1,4}$/.test(
        line,
      )
    )
      continue;
    for (const raw of line.split(/[。；;！？!?]/)) {
      const clause = raw.slice(0, 4096).trim().replace(/\s+/g, " ");
      const rank = quality(clause);
      if (!rank) continue;
      for (const { lesson, term, pattern } of topics) {
        const key = lesson + ":" + term;
        if ((chosen.get(key)?.rank || 0) >= rank || !pattern.test(clause))
          continue;
        chosen.set(key, { item: { lesson, term, source }, rank });
      }
    }
  }
  return Array.from(chosen.values(), ({ item }) => item).slice(0, 100);
}
