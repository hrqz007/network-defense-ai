"""RADIUS wire checks. All test data is synthetic or from RFC 2865 §7.2."""

import hashlib
import hmac
import secrets
import socket
import struct

import pytest

from app import radius_lab as lab


def test_standard_response_authenticator_vector():
    challenge = bytes.fromhex("2aee86f08d0d55969ca5978e0d3367a2")
    reply = bytes.fromhex(
        "02010038 15efbc7dab26cfa3dc34d9c03c8601a4 "
        "060600000002 070600000001 0806fffffffe "
        "0a0600000002 0d0600000001 0c06000005dc"
    )
    assert lab._response_authenticator(reply, challenge, b"xyzzy5461") == reply[4:20]


def test_nas_and_server_on_wire():
    key, password = secrets.token_bytes(32), secrets.token_bytes(24)
    request = lab._request(17, b"lab", password, key)
    assert request[:4] == struct.pack("!BBH", 1, 17, len(request))
    assert request[20:22] == bytes([80, 18])
    unsigned = request[:22] + bytes(16) + request[38:]
    assert request[22:38] == hmac.new(key, unsigned, "md5").digest()
    assert request[38:45] == b"\x01\x05lab\x03\x13"
    assert (
        request[46:62]
        == hashlib.md5(request[45:46] + password + request[4:20]).digest()
    )
    reply = lab._server(request, key, {b"lab": password})
    assert reply[:4] == bytes([2, 17, 0, 38])
    unsigned = reply[:4] + request[4:20] + bytes([80, 18]) + bytes(16)
    assert reply[22:] == hmac.new(key, unsigned, "md5").digest()
    preimage = reply[:4] + request[4:20] + reply[20:] + key
    assert reply[4:20] == hashlib.md5(preimage).digest()
    assert lab._decode(reply, key, request)[0] == 2
    assert lab._server(request, key, {})[0] == 3
    assert lab._server(request, key, {b"lab": secrets.token_bytes(24)})[0] == 3
    assert lab._server(request, secrets.token_bytes(32), {b"lab": password}) is None


def test_client_requires_both_authenticators_and_matching_request():
    key, password = secrets.token_bytes(32), secrets.token_bytes(24)
    request = lab._request(4, b"lab", password, key)
    reply = lab._server(request, key, {b"lab": password})
    assert lab._decode(reply, key, lab._request(4, b"lab", password, key)) is None
    assert lab._decode(reply, key, lab._request(5, b"lab", password, key)) is None
    assert lab._decode(reply[:4] + bytes(16) + reply[20:], key, request) is None
    # A valid Response Authenticator cannot replace the Message-Authenticator.
    no_mac = reply[:22] + bytes(16)
    auth = lab._response_authenticator(no_mac, request[4:20], key)
    assert lab._decode(no_mac[:4] + auth + no_mac[20:], key, request) is None


@pytest.mark.parametrize(
    "extra", [b"\x01", b"\x01\x00", b"\x01\x04x", b"P\x12" + bytes(16)]
)
def test_malformed_attribute_is_discarded(extra):
    key = secrets.token_bytes(32)
    request = lab._signed(1, 1, secrets.token_bytes(16), extra, key)
    assert lab._decode(request, key) is None


def test_fresh_credentials_no_socket_and_only_four_boolean_outputs(monkeypatch):
    requests = []
    real = lab._request

    def capture(*args):
        packet = real(*args)
        requests.append(packet)
        return packet

    def no_network(*args, **kwargs):
        pytest.fail("unexpected socket")

    monkeypatch.setattr(socket, "socket", no_network)
    monkeypatch.setattr(lab, "_request", capture)
    for _ in range(2):
        assert lab.run_radius() == {
            "accept": True,
            "reject": True,
            "timeout": True,
            "integrity": True,
        }
    assert len({packet[4:20] for packet in requests}) == 6
    assert requests[0][40:64] != requests[3][40:64]


@pytest.mark.parametrize("flag", ["request_path", "service_ready", "reply_path"])
def test_missing_path_or_service_never_implies_rejection(flag):
    assert not any(lab.run_radius(**{flag: False}).values())


def test_empty_user_table_and_silent_failure(monkeypatch):
    assert lab.run_radius(users=False) == {
        "accept": False,
        "reject": True,
        "timeout": True,
        "integrity": True,
    }
    monkeypatch.setattr(lab, "_server", lambda *args: None)
    assert not any(lab.run_radius().values())


def test_policy_disabled_has_no_sensitive_trace(monkeypatch):
    def disabled(*args):
        raise ValueError("blocked")

    monkeypatch.setattr(hashlib, "md5", disabled)
    assert not any(lab.run_radius().values())
