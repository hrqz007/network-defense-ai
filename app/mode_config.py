"""Protected IKEv1 transactions for the closed, two-peer classroom exercise.

Wire subset: draft-ietf-ipsec-isakmp-mode-cfg-05 §§3, 5.1 and
draft-beaulieu-ike-xauth-02 §§5.1, 6. Both ephemeral peers are preconfigured
for Generic XAUTH and IPv4 pull. No external transport or vendor discovery.
The caller provides only disposable credentials and a synthetic pool mapping.
"""

from __future__ import annotations

from collections.abc import Callable
from hmac import compare_digest, digest
from ipaddress import IPv4Address
from secrets import token_bytes
from struct import pack, unpack

from . import ike_lab as ike

_HASH, _ATTR, _TRANSACTION = 8, 14, 6
_REQUEST, _REPLY, _SET, _ACK = 1, 2, 3, 4
_USER, _PASSWORD, _STATUS, _ADDRESS = 16521, 16522, 16527, 1


def _variable(kind, value=b""):
    return pack("!HH", kind, len(value)) + value


def _attributes(data):
    fields = {}
    while data:
        ike._require(len(data) >= 4)
        tag, n = unpack("!HH", data[:4])
        data = data[4:]
        kind = tag & 0x7FFF
        ike._require(kind not in fields)
        if tag & 0x8000:
            ike._require(kind == _STATUS and n in (0, 1))
            fields[kind] = n
        else:
            ike._require(kind in (_USER, _PASSWORD, _ADDRESS) and n <= len(data))
            fields[kind], data = data[:n], data[n:]
    return fields


def _seal(peer, mid, iv, identifier, kind, fields):
    body = pack("!BBH", kind, 0, identifier) + fields
    mac = digest(peer.a, mid + ike._chain((_ATTR, body)), peer.hash)
    clear = ike._chain((_HASH, mac), (_ATTR, body))
    cipher = ike._cbc(peer.cipher, iv, clear + bytes(-len(clear) % 16), True)
    return (
        ike._HEADER.pack(
            *peer.cookies,
            _HASH,
            0x10,
            _TRANSACTION,
            1,
            mid,
            ike._HEADER.size + len(cipher),
        )
        + cipher
    )


def _open(peer, mid, iv, identifier, expected, wire):
    header = ike._HEADER.size
    ike._require(header < len(wire) <= 1024 and (len(wire) - header) % 16 == 0)
    ike._require(
        ike._HEADER.unpack(wire[:header])
        == (*peer.cookies, _HASH, 0x10, _TRANSACTION, 1, mid, len(wire))
    )
    clear = ike._cbc(peer.cipher, iv, wire[header:], False)
    offset = 4 + peer.hash().digest_size
    ike._require(len(clear) >= offset + 8)
    ike._require(clear[:4] == pack("!BBH", _ATTR, 0, offset))
    nxt, reserved, n = unpack("!BBH", clear[offset : offset + 4])
    ike._require(nxt == reserved == 0 and n >= 8 and 0 <= len(clear) - offset - n < 16)
    attr = clear[offset : offset + n]
    ike._require(compare_digest(clear[4:offset], digest(peer.a, mid + attr, peer.hash)))
    ike._require(attr[4:8] == pack("!BBH", expected, 0, identifier))
    return _attributes(attr[8:])


class _Transaction:
    """One encrypted request/reply or set/ack. Never advance the phase-1 IV."""

    def __init__(self, sender, receiver, prefix, identifier, trace):
        self.sender, self.receiver = sender, receiver
        self.identifier = identifier
        # Reserve prefix 1 for the separate Quick Mode in ike_lab.
        self.mid = bytes([prefix]) + token_bytes(3)
        self.trace = trace
        self.label = "config" if prefix == 4 else "xauth"
        self.next = _SET if prefix == 3 else _REQUEST
        self.iv = {p: p.hash(p.iv + self.mid).digest()[:16] for p in (sender, receiver)}

    def deliver(self, kind, fields):
        ike._require(kind == self.next)
        src, dst = self.sender, self.receiver
        wire = _seal(src, self.mid, self.iv[src], self.identifier, kind, fields)
        decoded = _open(dst, self.mid, self.iv[dst], self.identifier, kind, wire)
        if self.trace is not None:
            self.trace(self.label, wire, {})
        self.iv[src] = self.iv[dst] = wire[-16:]
        self.sender, self.receiver = dst, src
        self.next = kind + 1 if kind in (_REQUEST, _SET) else None
        return decoded


def _check_field(value):
    ike._require(
        isinstance(value, bytes)
        and 0 < len(value) <= 128
        and all(32 <= b <= 126 for b in value)
    )


def run_config(
    client: ike._Peer,
    gateway: ike._Peer,
    *,
    username: bytes,
    password: bytes,
    authenticate: Callable[[bytes, bytes], bool | None],
    allocate: Callable[[], bytes | None],
    trace=None,
):
    """Perform one admission attempt. Only the in-memory caller sees the lease.

    None from authentication denotes no service reply, distinct from denial.
    On an invalid exchange, fail closed without returning any frame contents.
    """
    ike._require(
        client.role == 0
        and gateway.role == 1
        and client.stage == gateway.stage == 6
        and not any(getattr(p, "_cfg_done", False) for p in (client, gateway))
    )
    observed = {"xauth_frames": 0, "config_frames": 0}

    def count(label, frame, info):
        observed[label + "_frames"] += 1
        if trace is not None:
            trace(label, frame, info)

    complete = False
    try:
        _check_field(username)
        _check_field(password)
        xid = int.from_bytes(token_bytes(2), "big")
        # Generic XAUTH omits XAUTH_TYPE. Username and password are carried
        # only inside the authenticated, encrypted reply on this private SA.
        ask = _Transaction(gateway, client, 2, xid, count)
        fields = ask.deliver(_REQUEST, _variable(_USER) + _variable(_PASSWORD))
        ike._require(fields == {_USER: b"", _PASSWORD: b""})
        reply = ask.deliver(
            _REPLY, _variable(_USER, username) + _variable(_PASSWORD, password)
        )
        ike._require(set(reply) == {_USER, _PASSWORD})
        _check_field(reply[_USER])
        _check_field(reply[_PASSWORD])
        verdict = authenticate(reply[_USER], reply[_PASSWORD])
        ike._require(verdict is None or isinstance(verdict, bool))
        decision = _Transaction(gateway, client, 3, xid, count)
        status = decision.deliver(_SET, ike._attr(_STATUS, int(verdict is True)))
        ike._require(status == {_STATUS: int(verdict is True)})
        ike._require(decision.deliver(_ACK, b"") == {})
        state = {None: "timeout", False: "rejected", True: "accepted"}[verdict]
        if status[_STATUS] != 1:
            return {"xauth": state, "address": None, **observed}

        pull = _Transaction(client, gateway, 4, (xid + 1) & 0xFFFF, count)
        ike._require(pull.deliver(_REQUEST, _variable(_ADDRESS)) == {_ADDRESS: b""})
        lease = allocate()
        if lease is None:
            return {"xauth": state, "address": None, **observed}
        ike._require(isinstance(lease, bytes) and len(lease) == 4)
        addr = IPv4Address(lease)
        ike._require(
            lease[0] != 0
            and not (
                addr.is_loopback
                or addr.is_multicast
                or addr.is_link_local
                or addr.is_reserved
            )
        )
        assigned = pull.deliver(_REPLY, _variable(_ADDRESS, lease))
        ike._require(assigned == {_ADDRESS: lease})
        complete = True
        return {"xauth": state, "address": assigned[_ADDRESS], **observed}
    finally:
        # These disposable peer objects are never reused across attempts.
        client._cfg_done = gateway._cfg_done = True
        if not complete:
            client.stage = gateway.stage = -1
