"""Synthetic two-sided NAT labs. No file from a student or an external service."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pydantic import ValidationError
from test_egress_evidence import _project
from test_simulation_faults import _device, _link

from app import engineering_review as er
from app import joint_audit, packet, publishing

PAT = "ip nat inside source list 101 interface FastEthernet0/1 overload"
ACL = "access-list 101 permit ip 10.0.0.0 0.0.0.255 any"
STATIC = "ip nat inside source static"
WEB = STATIC + " tcp 10.0.0.2 80 198.51.100.2 80"
MAIL = STATIC + " tcp 10.0.0.3 25 interface Serial0/1/0 25 extendable"
REPORT = "【第 52 段】我们配置了静态NAT端口映射向外网发布服务。例如，公网的80端口映射到内网网站的80端口，25端口映射到邮件服务器。"


def pat_case(back=False):
    # The external host can always reply to the adjacent router address.
    # Only one variant can return a packet to the private subnet unaided.
    external = _device(4, "Pc", host=True).replace("10.0.0.", "198.51.100.")
    if not back:
        external = external.replace(
            "198.51.100.1</PORT_GATEWAY>", "198.51.100.99</PORT_GATEWAY>"
        )
    devices = [
        _device(1, "Pc", host=True),
        _device(2, "Switch"),
        _device(
            3,
            "Router",
            "interface FastEthernet0/0",
            "ip address 10.0.0.1 255.255.255.0",
            "ip nat inside",
            "no shutdown",
            "!",
            "interface FastEthernet0/1",
            "ip address 198.51.100.1 255.255.255.0",
            "ip nat outside",
            "no shutdown",
            "!",
            ACL,
            PAT,
        ),
        external,
    ]
    links = [
        _link(1, 2, "0", "0/1"),
        _link(2, 3, "0/2", "0/0"),
        _link(3, 4, "0/1", "0", True),
    ]
    return f"<PACKETTRACER5><VERSION>9.0</VERSION><NETWORK><DEVICES>{''.join(devices)}</DEVICES><LINKS>{''.join(links)}</LINKS></NETWORK></PACKETTRACER5>"


@pytest.fixture(scope="module")
def cases():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Frontend dependencies unavailable")
    source = r"""
const input = JSON.parse(require("fs").readFileSync(0,"utf8"));
const code = require("esbuild").buildSync({
  stdin: {contents: "export {readNetwork} from './src/packet'; export {runSimulation} from './src/simulation'; export {auditReport} from './src/auditReport'",
    resolveDir:process.cwd(),loader:"ts"},
  format:"cjs",platform:"node",bundle:true,write:false
}).outputFiles[0].text;
const m={exports:{}};
new Function("module","exports","require",code)(m,m.exports,require);
const {readNetwork,runSimulation,auditReport}=m.exports;
const initial = Math.random;
const result={};
for (const [k,[xml,report]] of Object.entries(input)){
  const p=readNetwork(xml);
  const before=JSON.stringify(p);
  const sim=k.startsWith("trial")?runSimulation(xml,p):undefined;
  if (JSON.stringify(p)!==before || Math.random!==initial) throw Error("side effects");
  const {claims}=auditReport(report,p);
  result[k]={packet:{...p.packet,simulation:sim},claims};
}
process.stdout.write(JSON.stringify(result));
"""
    pat = _project("101", ACL)
    samples = {
        "outgoing": [pat, "我们使用 PAT 让内网用户访问外部 Web 网站 TCP 80。"],
        "mention": [pat, "静态 NAT 的原理。例题采用端口映射发布 Web TCP 80。"],
        "negative": [pat, "本项目不对外发布网站，未配置静态 NAT 端口映射 TCP 80。"],
        "unfinished": [pat, "本项目尚未完成静态 NAT 端口映射，TCP 80。"],
        "theory": [pat, "本项目的NAT配置提供上网，静态NAT可将80端口映射到Web服务器。"],
        "future": [pat, "我们暂时不打算采用静态NAT对外发布网站TCP 80。"],
        "lesson": [pat, "通常可以通过静态NAT映射TCP 80对外发布网站。"],
        "upstream": [pat, "端口映射由上游运营商负责，已配置静态NAT发布网站 TCP 80。"],
        "route": [pat, "本项目对外直接路由，网站 TCP 80 无需配置静态 NAT。"],
        "pattern": [pat, "例如，将公网 TCP 80 端口映射到内部 Web 服务器。"],
        "missing": [pat, REPORT],
        "web": [_project("101", ACL, WEB), REPORT],
        "both": [_project("101", ACL, WEB, MAIL), REPORT],
        "dual": [_project("101", ACL, dual=True), REPORT],
        "brief": [_project("101", ACL, truncate=True), REPORT],
        "unparsed": [_project("101", ACL, WEB + " route-map Unread"), REPORT],
        "wrong_host": [_project("101", ACL, WEB.replace("10.0.0.2", "10.0.0.3")), WEB],
        "wrong_port": [
            _project("101", ACL, WEB.replace(".2 80 198", ".2 8080 198")),
            WEB,
        ],
        "wrong_proto": [_project("101", ACL, WEB.replace("tcp", "udp")), WEB],
        "one_to_one": [_project("101", ACL, STATIC + " 10.0.0.2 198.51.100.2"), WEB],
        "explicit": [
            _project("101", ACL, WEB + "80"),
            "我们配置静态端口映射，将公网 198.51.100.2:8080 映射到内网 10.0.0.2:80。",
        ],
        "combined": [pat, "本项目已配置静态 NAT 对外发布 TCP 80/25。"],
        "publish": [pat, "已配置网站 TCP 80、邮件 TCP 25 静态发布。"],
        "transfer": [
            pat,
            "在出口已配置静态NAT，TCP 80/25 映射到内网网站及邮件服务器。",
        ],
        "acl_bound": [
            _project(
                "101", ACL, "interface Serial0/1/0", "ip access-group 101 in", "!"
            ),
            REPORT,
        ],
        "trial_loss": [pat_case(), REPORT],
        "trial_back": [pat_case(True), REPORT],
        "trial_none": [pat_case().replace(PAT, ""), REPORT],
        "trial_other": [
            pat_case().replace(PAT, f"{PAT}</LINE><LINE>{WEB}"),
            REPORT,
        ],
    }
    result = subprocess.run(
        ["node", "-e", source],
        cwd=root,
        input=json.dumps(samples),
        encoding="utf8",
        capture_output=True,
        check=True,
        timeout=45,
    )
    assert all(
        s not in result.stdout
        for s in [
            "10.0.0.",
            "198.51.100.",
            "PrivateName",
            "Unread",
            "ip nat inside source",
            "private-",
        ]
    )
    return {
        k: er.Submission.model_validate(v) for k, v in json.loads(result.stdout).items()
    }


@pytest.mark.parametrize(
    "key",
    [
        "outgoing",
        "mention",
        "negative",
        "lesson",
        "route",
        "upstream",
        "pattern",
        "unfinished",
        "theory",
        "future",
    ],
)
def test_does_not_invent_inbound_requirement(cases, key):
    assert not any(c.publication for c in cases[key].claims)
    assert not publishing.review(cases[key], [])


def test_pat_is_not_publication(cases):
    for key in ["combined", "missing", "publish", "transfer"]:
        x = cases[key]
        assert [c.publication.outsidePort for c in x.claims if c.publication] == [
            80,
            25,
        ]
        (f,) = publishing.review(x, [])
        assert f["rule"] == "PUBLISH-MISSING" and f["level"] == "风险"
        assert "Web TCP 80、邮件 TCP 25" in f["title"]
        assert "ACL 101" in f["evidence"] and "show ip nat translations" in f["verify"]
        assert not publishing.review(x, [f])
    assert "ACL 101" not in publishing.review(cases["acl_bound"], [])[0]["evidence"]
    x = cases["missing"]
    rows = joint_audit.analyze(x.claims, x.packet, {}, {})["rows"]
    assert all(r["status"] == "待核对" and r["source"] == "第 52 段" for r in rows)


def test_partial_match_never_validates_both_ports(cases):
    fs = publishing.review(cases["web"], [])
    (missing,) = [f for f in fs if f["rule"] == "PUBLISH-MISSING"]
    assert "25" in missing["title"] and "80" not in missing["title"]
    f = publishing.review(cases["both"], [])
    assert f and all(item["rule"] == "PUBLISH-CHECK" for item in f)
    assert cases["both"].packet.signals.publications[1].iface == "Serial0/1/0"


@pytest.mark.parametrize("key", ["wrong_host", "wrong_port", "wrong_proto"])
def test_same_port_requires_destination_and_transport(cases, key):
    (f,) = publishing.review(cases[key], [])
    assert f["rule"] == "PUBLISH-TARGET" and f["level"] == "风险"


def test_translated_ports_and_aliases(cases):
    x = cases["explicit"]
    (m,) = x.packet.signals.publications
    (c,) = x.claims
    p = c.publication
    assert p.insidePort == 80 and p.outsidePort == 8080
    assert p.inside == m.inside and p.outside == m.outside
    assert publishing.review(x, [])[0]["rule"] == "PUBLISH-CHECK"


def test_unknown_coverage_and_other_designs(cases):
    for key in ["brief", "dual", "unparsed", "one_to_one"]:
        assert all(f["level"] == "待验证" for f in publishing.review(cases[key], []))
    for policy in ["upstream", "routed"]:
        x = cases["missing"].model_copy(update={"exitPolicy": policy})
        (f,) = publishing.review(x, [])
        assert f["level"] == "待验证" and "show ip nat" not in f["verify"]
    x = cases["both"].model_copy(deep=True)
    x.packet.signals.publications.clear()
    assert all(f["level"] == "待验证" for f in publishing.review(x, []))


def test_pat_pair_controls_return_path(cases):
    for key, reply in [("trial_loss", False), ("trial_back", True)]:
        x = cases[key]
        s = x.packet.simulation
        assert s.pat.device == "R1"
        (row,) = s.pat.samples
        assert row.reply is reply and row.source == "PC1" and row.target == "PC2"
        assert s.nat[0].status == "translated_reply"
        (f,) = publishing.review(x, [])
        assert f["rule"] == "PUBLISH-MISSING" and "1 个出站样本" in f["evidence"]
    assert cases["trial_none"].packet.simulation.pat is None
    assert cases["trial_other"].packet.simulation.pat is None


def test_pat_trial_needs_complete_exit_and_matching_baseline(cases):
    for field in [
        "wrong_source",
        "truncated",
        "wrong_rule",
        "multiple",
        "dynamic_only",
        "missing_egress",
    ]:
        p = cases["trial_loss"].packet.model_dump()
        s = p["simulation"]
        if field == "wrong_source":
            s["pat"]["samples"][0]["source"] = "PC2"
        elif field == "truncated":
            s["truncated"] = True
        elif field == "wrong_rule":
            p["signals"]["checks"][0]["nat"] = ["static"]
        elif field == "multiple":
            p["signals"]["egress"] *= 2
        elif field == "dynamic_only":
            s["nat"][0]["status"] = "translated_only"
        else:
            p["signals"]["egress"] = []
        with pytest.raises(ValidationError):
            packet.Network.model_validate(p)


def test_typed_input_rejects_leaks_and_irrelevant_rules(cases):
    x = cases["both"]
    for change in [
        {"inside": "10.0.0.1"},
        {"insidePort": 0},
        {"outsidePort": 65536},
        {"protocol": "ip"},
        {"iface": "Serial0/1/0"},
    ]:
        with pytest.raises(ValidationError):
            packet.Publication.model_validate(
                x.packet.signals.publications[0].model_dump() | change
            )
    with pytest.raises(ValidationError):
        joint_audit.Claim.model_validate(x.claims[0].model_dump() | {"token": "ACL"})
    with pytest.raises(ValidationError):
        joint_audit.ServicePublication(
            protocol="tcp", inside="10.0.0.1", insidePort=80, outsidePort=80
        )
