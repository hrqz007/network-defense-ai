from decimal import Decimal as D
from ipaddress import IPv4Network
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Item(BaseModel):
    count: int = Field(ge=0, le=1000000)
    price: float = Field(ge=0, le=1e9, default=0)


class Calculation(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    tool: Literal["子网", "重叠", "端口", "设备", "带宽", "预算"]
    network: str = ""
    other: str = ""
    required: int = Field(default=0, ge=0, le=2**32)
    reserved: int = Field(default=0, ge=0, le=2**32)
    units: int = Field(default=1, ge=0, le=1000000)
    per_unit: float = Field(default=0, ge=0, le=1e9)
    percent: float = Field(default=0, ge=-100, le=10000)
    items: list[Item] = Field(default_factory=list, max_length=100)


def compute(x):
    if x.tool in ("子网", "重叠"):
        net = IPv4Network(x.network, strict=False)
        if x.tool == "重叠":
            result = {"重叠": net.overlaps(IPv4Network(x.other, strict=False))}
            formula = "比较两段闭区间是否相交"
        else:
            skip = int(net.prefixlen < 31)
            usable = net.num_addresses - 2 * skip
            result = {
                "网络": str(net.network_address),
                "掩码": str(net.netmask),
                "末址": str(net.broadcast_address),
                "首个可用": str(net[skip]),
                "最后可用": str(net[-1 - skip]),
                "总数": net.num_addresses,
                "可用": usable,
                "余量": usable - x.required - x.reserved,
                "满足": usable >= x.required + x.reserved,
            }
            formula = "2^(32−前缀)；普通子网扣网络与广播，/31 按点对点，/32 单地址。余量再扣需求与预留。"
    elif x.tool == "端口":
        if not float(x.per_unit).is_integer():
            raise ValueError
        result = {"端口余量": x.units * int(x.per_unit) - x.reserved - x.required}
        formula = "交换机台数 × 每台端口 − 预留端口总数 − 接入需求"
    elif x.tool == "设备":
        result = {
            "设备数": sum(v.count for v in x.items),
            "缺口": max(0, x.required - sum(v.count for v in x.items)),
        }
        formula = "累加清单各行数量，与需求比较"
    elif x.tool == "带宽":
        result = {"Mbps": round(x.units * x.per_unit * (1 + x.percent / 100), 4)}
        formula = "并发数 × 每路 Mbps × (1 + 变化率)"
    else:
        before = sum((D(str(v.price)) * v.count for v in x.items), D(0))
        result = {
            "合计": float(before.quantize(D(".01"))),
            "调整后": float(
                (before * (1 + D(str(x.percent)) / 100)).quantize(D(".01"))
            ),
        }
        formula = "数量 × 单价逐项求和，再乘 (1 + 变化率)"
    return dict(input=x.model_dump(), basis=formula, result=result)
