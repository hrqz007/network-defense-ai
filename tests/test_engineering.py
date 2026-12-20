"""Engineering rules are traceable, bounded and shared without calling an LLM."""

from urllib.parse import urlparse

import pytest

from app import engineering as eng


def test_integrity_and_attribution():
    assert len(eng.CARDS) >= 30
    assert len({c["id"] for c in eng.CARDS}) == len(eng.CARDS)
    for c in eng.CARDS:
        assert all(
            c[k]
            for k in (
                "title",
                "area",
                "tags",
                "applies",
                "principle",
                "mistake",
                "exception",
                "advice",
                "verify",
                "source",
                "material",
            )
        )
        u = urlparse(c["url"])
        assert u.scheme == "https" and u.hostname in {
            "www.cisco.com",
            "www.rfc-editor.org",
            "tutorials.ptnetacad.net",
        }
        assert "PDF 第" in c["material"] and "\\" not in str(c)
        assert eng.select(c["id"], 1) == [c]


@pytest.mark.parametrize(
    "term,expected",
    [
        ("IP 地址规划 地址范围相交", "IP-02"),
        ("IP 地址规划 IP4 在多处出现", "IP-03"),
        ("IP 地址规划 默认网关不匹配", "IP-04"),
        ("VLSM 子网容量", "IP-01"),
        ("Native VLAN", "L2-02"),
        ("LACP 两端被动", "L2-04"),
        ("OSPF 邻接问题", "RT-05"),
        ("动态路由配置了却没有学到", "RT-03"),
        ("DHCP 中继目标", "SRV-02"),
        ("ＨＳＲＰ 表面正常", "FHRP-01"),
        ("HSRP preempt track", "FHRP-02"),
        ("能出网却没有 NAT", "NAT-01"),
        ("show ip nat translations", "NAT-01"),
        ("医院门诊", "CASE-01"),
        ("报告与工程不一致", "DOC-01"),
    ],
)
def test_topic_specific_selection(term, expected):
    assert eng.select(term, 1)[0]["id"] == "ENG-" + expected


def test_multiple_subjects_and_limits():
    terms = "配置了动态路由却没学到、能出网但并没有 NAT、HSRP 配错表面正常"
    cards = eng.select(terms, 3)
    assert {c["id"] for c in cards} == {"ENG-RT-03", "ENG-NAT-01", "ENG-FHRP-01"}
    assert (
        eng.select("HSRP", 0)
        == eng.select("RIP", -1)
        == eng.select("native grip")
        == eng.select("")
        == []
    )
    assert len(eng.select("RIP " * 20000, 2)) == 2
    assert all("NAT" not in c["id"] for c in eng.select("native VLAN"))
