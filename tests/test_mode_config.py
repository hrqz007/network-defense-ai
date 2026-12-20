"""Private synthetic IKEv1 configuration transactions, without host networking."""

from hmac import digest
from secrets import token_bytes, token_hex
from struct import unpack
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives.ciphers import Cipher, modes

from app import ike_lab as ike
from app import mode_config as cfg

_LEASE = bytes([192, 0, 2, 17])


def peers(hash_name="sha1"):
    profile = SimpleNamespace(
        cipher="aes256",
        hash=hash_name,
        group=2,
        esp="3des",
        integrity="sha1",
        ike="v1",
        auth="psk",
    )
    psk = token_bytes(32)
    pair = [ike._Peer(i, profile, psk) for i in range(2)]
    for n in range(1, 7):
        pair[n % 2].receive(n, pair[(n - 1) % 2].send(n))
    return pair


def credentials():
    return token_hex(12).encode(), token_hex(24).encode()


@pytest.mark.parametrize("hash_name", ["sha1", "sha256"])
def test_protected_exchange_and_independent_decode(hash_name):
    pair = peers(hash_name)
    username, password = credentials()
    history = []
    phase1_iv = pair[0].iv
    result = cfg.run_config(
        *pair,
        username=username,
        password=password,
        authenticate=lambda u, p: (u, p) == (username, password),
        allocate=lambda: _LEASE,
        trace=lambda kind, wire, extra: history.append((kind, wire, extra)),
    )
    assert result == {
        "xauth": "accepted",
        "address": _LEASE,
        "xauth_frames": 4,
        "config_frames": 2,
    }
    assert pair[0].iv == pair[1].iv == phase1_iv
    assert [kind for kind, _, _ in history] == ["xauth"] * 4 + ["config"] * 2

    # Decode the six frames independently of the production message parser.
    # No live frame or imported account is accepted by this test.
    mids, xids = [], []
    types = [1, 2, 3, 4, 1, 2]
    values = []
    for i, (_, wire, extra) in enumerate(history):
        assert not extra and username not in wire and password not in wire
        side = pair[(0, 1, 0, 1, 1, 0)[i]]
        ci, cr, payload, version, exchange, flags, mid, size = unpack(
            "!8s8sBBBB4sI", wire[:28]
        )
        assert [ci, cr] == side.cookies
        assert (payload, version, exchange, flags, size) == (8, 16, 6, 1, len(wire))
        mids.append(mid)
        iv = (
            side.hash(phase1_iv + mid).digest()[:16]
            if i % 2 == 0
            else history[i - 1][1][-16:]
        )
        decrypt = Cipher(side.cipher, modes.CBC(iv)).decryptor()
        data = decrypt.update(wire[28:]) + decrypt.finalize()
        attr, reserved, offset = unpack("!BBH", data[:4])
        assert (attr, reserved, offset) == (14, 0, side.hash().digest_size + 4)
        nxt, reserved, length, kind, zero, xid = unpack(
            "!BBHBBH", data[offset : offset + 8]
        )
        assert (nxt, reserved, kind, zero) == (0, 0, types[i], 0)
        assert data[4:offset] == digest(
            side.a, mid + data[offset : offset + length], side.hash
        )
        xids.append(xid)
        values.append(data[offset + 8 : offset + length])
    assert len(set(mids)) == 3 and all(mids[x] == mids[x + 1] for x in (0, 2, 4))
    assert all(mid != bytes(4) for mid in mids)
    assert xids == [xids[0]] * 4 + [xids[4]] * 2 and xids[0] != xids[4]
    assert values[0] == bytes.fromhex("4089 0000 408a 0000")
    assert (
        values[1]
        == bytes.fromhex("4089 0018") + username + bytes.fromhex("408a 0030") + password
    )
    assert values[2:] == [
        bytes.fromhex("c08f 0001"),
        b"",
        bytes.fromhex("0001 0000"),
        bytes.fromhex("0001 0004") + _LEASE,
    ]
    with pytest.raises(ValueError):
        cfg.run_config(
            *pair,
            username=username,
            password=password,
            authenticate=lambda *_: True,
            allocate=lambda: _LEASE,
        )
    for n in range(7, 10):
        pair[n % 2].receive(n, pair[(n - 1) % 2].send(n))
    assert all(p.stage == 9 for p in pair)


@pytest.mark.parametrize(
    "verdict,state", [(None, "timeout"), (False, "rejected"), (True, "accepted")]
)
def test_denial_timeout_and_empty_pool_stop_before_quick(verdict, state):
    pair = peers()
    username, password = credentials()
    events = []
    result = cfg.run_config(
        *pair,
        username=username,
        password=password,
        authenticate=lambda *_: verdict,
        allocate=lambda: events.append("allocate"),
        trace=lambda tag, *_: events.append(tag),
    )
    assert result == {
        "xauth": state,
        "address": None,
        "xauth_frames": 4,
        "config_frames": int(verdict is True),
    }
    assert events == ["xauth"] * 4 + (["config", "allocate"] if verdict is True else [])
    with pytest.raises(ValueError):
        pair[0].send(7)


@pytest.mark.parametrize(
    "case",
    [
        "missing_ack",
        "wrong_id",
        "invalid_type",
        "unexpected_field",
        "damaged",
        "cross_transaction",
    ],
)
def test_invalid_reply_aborts_before_allocation(case, monkeypatch):
    pair = peers()
    username, password = credentials()
    original = cfg._seal
    first = []

    def fixture(peer, mid, iv, identifier, kind, fields):
        if kind != cfg._ACK:
            wire = original(peer, mid, iv, identifier, kind, fields)
            first.append(wire)
            return wire
        if case == "missing_ack":
            return b""
        if case == "cross_transaction":
            return first[0]
        if case == "wrong_id":
            identifier ^= 1
        elif case == "invalid_type":
            kind = cfg._REQUEST
        elif case == "unexpected_field":
            fields = cfg._variable(cfg._ADDRESS, _LEASE)
        wire = original(peer, mid, iv, identifier, kind, fields)
        return wire[:-1] if case == "damaged" else wire

    monkeypatch.setattr(cfg, "_seal", fixture)
    with pytest.raises(ValueError, match="isolated protocol"):
        cfg.run_config(
            *pair,
            username=username,
            password=password,
            authenticate=lambda *_: True,
            allocate=lambda: pytest.fail("no lease before a valid acknowledgement"),
        )
    assert all(p.stage < 0 for p in pair)


@pytest.mark.parametrize(
    "lease", [b"", bytes(4), bytes([127, 0, 0, 1]), bytes([224, 0, 0, 1]), b"wrong"]
)
def test_reject_invalid_assignment(lease):
    pair = peers()
    username, password = credentials()
    with pytest.raises(ValueError):
        cfg.run_config(
            *pair,
            username=username,
            password=password,
            authenticate=lambda *_: True,
            allocate=lambda: lease,
        )
    assert all(p.stage < 0 for p in pair)


def test_closed_attribute_set_and_integrity():
    for malformed in (
        b"\x00",
        bytes.fromhex("0001 0004 0000"),
        bytes.fromhex("c08f 0002"),
        bytes.fromhex("0001 0000 0001 0000"),
        bytes.fromhex("8001 0000"),
    ):
        with pytest.raises(ValueError):
            cfg._attributes(malformed)
    a, b = peers()
    transaction = cfg._Transaction(a, b, 4, 123, None)
    b.a = token_bytes(len(b.a))
    with pytest.raises(ValueError):
        transaction.deliver(cfg._REQUEST, cfg._variable(cfg._ADDRESS))
