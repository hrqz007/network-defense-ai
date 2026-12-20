"""Isolated RADIUS/CHAP exercise for a simulated NAS and server.

Only synthetic accounts exist here. No sockets, log records or persistent state.
MD5 is confined to the legacy wire format in RFC 2865 and RFC 3579 §3.2.
"""

import hashlib
import hmac
import secrets
import struct

_REQUEST, _ACCEPT, _REJECT = 1, 2, 3
_USER, _CHAP, _NAS, _PORT_TYPE, _MA = 1, 3, 32, 61, 80
_HEADER = struct.Struct("!BBH16s")


def _attr(kind: int, data: bytes) -> bytes:
    return bytes((kind, len(data) + 2)) + data


def _chap(identifier: bytes, password: bytes, challenge: bytes) -> bytes:
    return identifier + hashlib.md5(identifier + password + challenge).digest()


def _response_authenticator(packet: bytes, challenge: bytes, key: bytes) -> bytes:
    return hashlib.md5(packet[:4] + challenge + packet[20:] + key).digest()


def _signed(code, identifier, challenge, attrs, key):
    # Both HMACs use the request authenticator. In responses, insert the
    # Message-Authenticator *before* computing the Response Authenticator.
    size = _HEADER.size + 18 + len(attrs)
    head = _HEADER.pack(code, identifier, size, challenge)
    mac = hmac.digest(key, head + _attr(_MA, bytes(16)) + attrs, "md5")
    packet = head + _attr(_MA, mac) + attrs
    if code != _REQUEST:
        auth = _response_authenticator(packet, challenge, key)
        packet = head[:4] + auth + packet[20:]
    return packet


def _decode(packet, key, request=None):
    """Accept only this lab's profile. Silently discard invalid packets."""
    if not packet or not 38 <= len(packet) <= 4096:
        return None
    code, identifier, length, auth = _HEADER.unpack_from(packet)
    if length != len(packet):
        return None
    if request is None:
        if code != _REQUEST:
            return None
        challenge = auth
    else:
        if code not in (_ACCEPT, _REJECT) or identifier != request[1]:
            return None
        challenge = request[4:20]
        if not hmac.compare_digest(
            auth, _response_authenticator(packet, challenge, key)
        ):
            return None

    attrs = {}
    offset = _HEADER.size
    while offset < length:
        if length - offset < 2:
            return None
        kind, size = packet[offset : offset + 2]
        if size < 3 or size > length - offset or kind in attrs:
            return None
        attrs[kind] = packet[offset + 2 : offset + size]
        if kind == _MA:
            if size != 18:
                return None
            # Preserve the original attribute order for verification.
            signed = packet[:4] + challenge + packet[20 : offset + 2]
            mac = hmac.digest(key, signed + bytes(16) + packet[offset + size :], "md5")
            if not hmac.compare_digest(mac, attrs[kind]):
                return None
        offset += size
    if _MA not in attrs:
        return None
    return code, attrs


def _request(identifier, user, password, key):
    # RFC 2865 §5.3 allows the request authenticator to double as challenge.
    challenge = secrets.token_bytes(16)
    response = _chap(secrets.token_bytes(1), password, challenge)
    attrs = (
        _attr(_USER, user)
        + _attr(_CHAP, response)
        + _attr(_NAS, b"lab-nas")
        + _attr(_PORT_TYPE, struct.pack("!I", 5))  # Virtual
    )
    return _signed(_REQUEST, identifier, challenge, attrs, key)


def _server(packet, key, accounts):
    decoded = _decode(packet, key)
    if not decoded:
        return None
    _, attrs = decoded
    if set(attrs) != {_USER, _CHAP, _NAS, _PORT_TYPE, _MA} or len(attrs[_CHAP]) != 17:
        return None
    challenge = packet[4:20]
    proof = attrs[_CHAP]
    password = accounts.get(attrs[_USER])
    valid = password is not None and hmac.compare_digest(
        proof, _chap(proof[:1], password, challenge)
    )
    return _signed(_ACCEPT if valid else _REJECT, packet[1], challenge, b"", key)


def run_radius(
    *,
    request_path: bool = True,
    service_ready: bool = True,
    reply_path: bool = True,
    users: bool = True,
) -> dict[str, bool]:
    """Return checks passed, not live student login results.

    Path and service flags gate the in-memory exchange. Timeout is a separate
    lost-reply control. An absent or invalid reply is never an Access-Reject.
    """
    failed = {"accept": False, "reject": False, "timeout": False, "integrity": False}
    if not (request_path and service_ready and reply_path):
        return failed
    try:
        key = secrets.token_bytes(32)
        user = secrets.token_hex(12).encode("ascii")
        password = secrets.token_bytes(24)
        accounts = {user: password} if users else {}

        def exchange(identifier, candidate, *, drop=False):
            request = _request(identifier, user, candidate, key)
            reply = _server(request, key, accounts)
            received = _decode(None if drop else reply, key, request)
            return request, reply, received[0] if received else None

        request, reply, accepted = exchange(1, password)
        _, _, rejected = exchange(2, secrets.token_bytes(24))
        _, lost, timed = exchange(3, password, drop=True)
        if not reply or not lost or accepted is None or rejected is None:
            return failed
        # Negative controls exercise both verifiers with a damaged test frame.
        bad_request = request[:-1] + bytes([request[-1] ^ 1])
        bad_reply = reply[:-1] + bytes([reply[-1] ^ 1])
        return {
            "accept": accepted == _ACCEPT,
            "reject": rejected == _REJECT,
            "timeout": timed is None,
            "integrity": _server(bad_request, key, accounts) is None
            and _decode(bad_reply, key, request) is None,
        }
    except (ValueError, OSError, struct.error):
        # E.g. the host crypto policy disallows the old RADIUS format.
        return failed


def temporary_login(*, drop=False):
    """A single-use test identity. The gateway must use the values it received.

    The XAUTH Generic peer submits its credentials inside the encrypted lab
    exchange. Only the gateway constructs the RADIUS CHAP request. No network
    service, uploaded account, or reusable login is accepted by this API.
    """
    key = secrets.token_bytes(32)
    username = secrets.token_hex(12).encode("ascii")
    password = secrets.token_hex(24).encode("ascii")
    used = False

    def authenticate(name: bytes, secret: bytes):
        nonlocal used
        if used:
            return None
        used = True
        request = _request(secrets.randbelow(256), name, secret, key)
        reply = _server(request, key, {username: password})
        decoded = _decode(None if drop else reply, key, request)
        return None if decoded is None else decoded[0] == _ACCEPT

    return username, password, authenticate
