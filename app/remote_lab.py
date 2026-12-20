"""Offline remote-access trial using the VPN-bound OPL path observations.

OPL runs in the browser on the saved topology with its real IPs. This module
replays the *observed* request and reply payloads through a pair of ephemeral
ESP SAs. No plaintext project address or credential crosses that boundary.
"""

from secrets import token_bytes, token_hex

from . import ike_lab as ike
from . import mode_config, radius_lab


def _exchange(client, gateway, stages, trace):
    for n in stages:
        sender, receiver = (client, gateway) if n % 2 else (gateway, client)
        wire = sender.send(n)
        receiver.receive(n, wire)
        if trace is not None:
            trace("main" if n <= 6 else "quick", wire, {})


def _slot_address(slot):
    # 198.18.0.0/15 benchmarking space. A bijection with the zero-based slot,
    # avoiding .0/.255 suffixes. Never interpreted as the student's address.
    ike._require(0 <= slot < 65536)
    net, host = divmod(slot, 254)
    return bytes([198, 18 + net // 256, net % 256, 1 + host])


def run_session(profile, inside, *, control=None, trace=None):
    """One non-reusable login and one tunnel. Controls never change OPL input."""
    ike._require(
        ike.supported(profile) and control in (None, "reject", "timeout", "empty")
    )
    ike._require(0 <= inside.slot < inside.capacity <= 65536)
    expected = _slot_address(inside.slot)
    psk = token_bytes(32)
    client, gateway = (ike._Peer(i, profile, psk, xauth=True) for i in (0, 1))
    _exchange(client, gateway, range(1, 7), trace)
    name, secret, authenticate = radius_lab.temporary_login(drop=control == "timeout")
    response = mode_config.run_config(
        client,
        gateway,
        username=name,
        password=token_hex(24).encode("ascii") if control == "reject" else secret,
        authenticate=authenticate,
        allocate=lambda: None if control == "empty" else expected,
        trace=trace,
    )
    address = response["address"]
    result = {
        "main": 6,
        "xauth": response["xauth"],
        "xauthFrames": response["xauth_frames"],
        "configFrames": response["config_frames"],
        "assigned": False,
        "quick": 0,
        "esp": [0, 0],
        "targets": [],
    }
    if response["xauth"] != "accepted" or address is None:
        return result
    ike._require(
        control is None and address == expected and response["config_frames"] == 2
    )
    result["assigned"] = True
    # Quick Mode negotiates the assigned address and a *lab-only* address
    # range for anonymized targets. This never expands a project ACL.
    for peer, ip in [(client, address), (gateway, expected)]:
        peer.selectors = (
            bytes([1, 0, 0, 0]) + ip,
            bytes([4, 0, 0, 0, 192, 0, 2, 0, 255, 255, 255, 0]),
        )
        peer.configured = True
    _exchange(client, gateway, range(7, 10), trace)
    result["quick"] = 3
    outbound = client.channel(1), gateway.channel(1)
    inbound = gateway.channel(0), client.channel(0)
    sequence = 0
    for i, probe in enumerate(inside.probes, 1):
        endpoints = address, bytes([192, 0, 2, i])
        payload = bytes.fromhex(probe.nonce)
        echo = bytes.fromhex(probe.echo) if probe.echo else None
        outgoing = returned = 0
        # Counters are observations, not a fabricated response. Only the
        # original challenge actually seen back at the VPN gateway can return.
        for attempt in range(probe.sent):
            sequence += 1
            request = ike._echo(0, payload, endpoints, sequence)
            inner = ike.transfer(*outbound, request, trace)
            ike._require(inner[12:16] == expected and inner[28:] == payload)
            outgoing += 1
            if attempt + 1 != probe.replySeq:
                continue
            ike._require(echo is not None and echo == inner[28:])
            reply = ike._echo(1, echo, endpoints, sequence)
            plain = ike.transfer(*inbound, reply, trace)
            ike._require(plain[16:20] == address and plain[28:] == payload)
            returned += 1
        result["esp"][0] += outgoing
        result["esp"][1] += returned
        result["targets"].append(
            {
                "device": probe.target,
                "state": probe.state,
                "sent": outgoing,
                "arrived": probe.arrived,
                "replies": returned,
                "verified": probe.state == "reply" and returned > 0,
                **(
                    {"missingFilter": probe.missingFilter.model_dump()}
                    if probe.missingFilter
                    else {}
                ),
                **(
                    {"patControl": probe.patControl.model_dump()}
                    if probe.patControl
                    else {}
                ),
            }
        )
    return result


def exercise(profile, inside, trace=None):
    """Negative controls must stop before traffic even for a valid path sample."""
    baseline = run_session(profile, inside, trace=trace)
    if not baseline["assigned"] or baseline["quick"] != 3:
        return baseline
    for control, verdict, frames in (
        ("reject", "rejected", 0),
        ("timeout", "timeout", 0),
        ("empty", "accepted", 1),
    ):
        trial = run_session(profile, inside, control=control)
        ike._require(
            trial["xauth"] == verdict
            and not trial["assigned"]
            and trial["configFrames"] == frames
            and trial["quick"] == 0
            and trial["esp"] == [0, 0]
        )
    baseline["controls"] = ["reject", "timeout", "empty"]
    return baseline
