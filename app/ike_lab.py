"""In-memory IKEv1/ESP interop exercise for a legacy classroom profile.

No listener, endpoint, real credentials or uploaded packets. This is not a VPN
client. Each side generates fresh state. Only a small, explicit set of suites
works here. Never negotiate a fallback suite or alter system crypto policies.
"""

from hashlib import sha1, sha256
from hmac import compare_digest, digest
from secrets import token_bytes
from struct import Struct, pack, unpack

from cryptography.hazmat.decrepit.ciphers.algorithms import TripleDES
from cryptography.hazmat.primitives.asymmetric import dh
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

# RFC 2409 §6.2 public parameters. No key material is embedded.
_GROUP2 = int(
    """
FFFFFFFF FFFFFFFF C90FDAA2 2168C234 C4C6628B 80DC1CD1
29024E08 8A67CC74 020BBEA6 3B139B22 514A0879 8E3404DD
EF9519B3 CD3A431B 302B0A6D F25F1437 4FE1356D 6D51C245
E485B576 625E7EC6 F44C42E9 A637ED6B 0BFF5CB6 F406B7ED
EE386BFB 5A899FA5 AE9F2411 7C4B1FE6 49286651 ECE65381
FFFFFFFF FFFFFFFF
""".replace(" ", "").replace("\n", ""),
    16,
)
_HEADER = Struct("!8s8sBBBB4sI")
_ZERO = bytes(4)
_INSIDE = (bytes([192, 0, 2, 10]), bytes([198, 51, 100, 20]))
_HOSTS = (bytes([203, 0, 113, 10]), bytes([203, 0, 113, 20]))
_AES = {"aes128": 16, "aes192": 24, "aes256": 32}


def supported(p):
    return (
        p
        and p.ike == "v1"
        and p.auth == "psk"
        and p.group == 2
        and p.cipher in _AES
        and p.hash in ("unknown", "sha1", "sha256")
        and p.esp in (*_AES, "3des")
        and p.integrity in ("sha1", "sha256")
    )


def _require(ok):
    if not ok:
        raise ValueError("isolated protocol check did not complete")


def _attr(code, value):
    return pack("!HH", 0x8000 | code, value)


def _chain(*payloads):
    out = bytearray()
    for i, (_, value) in enumerate(payloads):
        nxt = payloads[i + 1][0] if i + 1 < len(payloads) else 0
        out += pack("!BBH", nxt, 0, 4 + len(value)) + value
    return bytes(out)


def _sa(profile, spi=b"", *, xauth=False):
    # IPsec DOI, SIT_IDENTITY_ONLY. Each peer accepts exactly one proposal.
    if not spi:
        protocol, transform = 1, 1
        attrs = (
            _attr(1, 7)
            + _attr(2, 4 if profile.hash == "sha256" else 2)
            + _attr(3, 65001 if xauth else 1)
            + _attr(4, profile.group)
            + _attr(14, _AES[profile.cipher] * 8)
        )
    else:
        protocol, transform = 3, 3 if profile.esp == "3des" else 12
        attrs = _attr(4, 1) + _attr(5, 5 if profile.integrity == "sha256" else 2)
        if profile.esp in _AES:
            attrs += _attr(6, _AES[profile.esp] * 8)
    transforms = _chain((3, pack("!BBH", 1, transform, 0) + attrs))
    proposal = pack("!BBBB", 1, protocol, len(spi), 1) + spi + transforms
    return pack("!II", 1, 1) + _chain((2, proposal))


def _cbc(cipher, iv, data, encrypt):
    box = Cipher(cipher, modes.CBC(iv))
    ctx = box.encryptor() if encrypt else box.decryptor()
    return ctx.update(data) + ctx.finalize()


def _prf_stream(key, seed, length, algo):
    prev = out = b""
    while len(out) < length:
        prev = digest(key, prev + seed, algo)
        out += prev
    return out[:length]


class _Peer:
    """One half of a closed exchange. Receive only serialized, checked payloads."""

    def __init__(self, role, profile, psk, *, xauth=False):
        self.xauth = xauth
        self.selectors = tuple(bytes([1, 0, 0, 0]) + ip for ip in _INSIDE)
        self.configured = not xauth
        self.role = role
        self.p = profile
        self.psk = psk
        self.hash = sha256 if profile.hash == "sha256" else sha1
        self.cookies = [bytes(8), bytes(8)]
        self.cookies[role] = token_bytes(8)
        self.private = (
            dh.DHParameterNumbers(_GROUP2, 2).parameters().generate_private_key()
        )
        self.public = [None, None]
        self.public[role] = (
            self.private.public_key().public_numbers().y.to_bytes(128, "big")
        )
        self.nonces = [None, None]
        self.nonces[role] = token_bytes(32)
        self.quick = [None, None]
        self.quick[role] = token_bytes(32)
        self.spi = [None, None]
        self.spi[role] = bytes([1 + token_bytes(1)[0] % 255]) + token_bytes(3)
        self.mid = _ZERO
        self.iv = None
        self.stage = 0

    def derive(self):
        peer = dh.DHPublicNumbers(
            int.from_bytes(self.public[1 - self.role], "big"),
            self.private.parameters().parameter_numbers(),
        ).public_key()
        shared = self.private.exchange(peer)
        self.skeyid = digest(self.psk, b"".join(self.nonces), self.hash)
        seed = shared + b"".join(self.cookies)
        self.d = digest(self.skeyid, seed + b"\x00", self.hash)
        self.a = digest(self.skeyid, self.d + seed + b"\x01", self.hash)
        e = digest(self.skeyid, self.a + seed + b"\x02", self.hash)
        n = _AES[self.p.cipher]
        key = e[:n] if len(e) >= n else _prf_stream(e, b"\0", n, self.hash)
        self.cipher = algorithms.AES(key)
        self.iv = self.hash(b"".join(self.public)).digest()[:16]

    def identity(self, i):
        identity = bytes([1, 0, 0, 0]) + _HOSTS[i]
        payload = (
            self.public[i]
            + self.public[1 - i]
            + self.cookies[i]
            + self.cookies[1 - i]
            + _sa(self.p, xauth=self.xauth)
            + identity
        )
        return identity, digest(self.skeyid, payload, self.hash)

    def quick_tail(self, i):
        return (
            (1, _sa(self.p, self.spi[i])),
            (10, self.quick[i]),
            (5, self.selectors[0]),
            (5, self.selectors[1]),
        )

    def proof(self, n, tail):
        payload = (
            self.mid + tail
            if n == 7
            else self.mid + self.quick[0] + tail
            if n == 8
            else b"\0" + self.mid + b"".join(self.quick)
        )
        return digest(self.a, payload, self.hash)

    def send(self, n):
        _require(n == self.stage + 1 and self.role == (n - 1) % 2)
        i = self.role
        if n <= 2:
            items = ((1, _sa(self.p, xauth=self.xauth)),)
        elif n <= 4:
            items = ((4, self.public[i]), (10, self.nonces[i]))
        elif n <= 6:
            identity, tag = self.identity(i)
            items = ((5, identity), (8, tag))
        else:
            if n == 7:
                self.start_quick(b"\x01" + token_bytes(3))
            tail = self.quick_tail(i) if n != 9 else ()
            items = ((8, self.proof(n, _chain(*tail))), *tail)
        data = _chain(*items)
        if n >= 5:
            data = _cbc(self.cipher, self.iv, data + bytes(-len(data) % 16), True)
            self.iv = data[-16:]
        self.stage = n
        return (
            _HEADER.pack(
                *self.cookies,
                items[0][0],
                0x10,
                2 if n <= 6 else 32,
                int(n >= 5),
                self.mid,
                len(data) + 28,
            )
            + data
        )

    def start_quick(self, mid):
        _require(self.configured and mid != _ZERO and self.stage == 6)
        self.mid = mid
        self.iv = self.hash(self.iv + mid).digest()[:16]

    def receive(self, n, wire):
        _require(n == self.stage + 1 and self.role == n % 2)
        ci, cr, nxt, version, exchange, flags, mid, size = _HEADER.unpack(wire[:28])
        _require(
            size == len(wire)
            and version == 0x10
            and flags == int(n >= 5)
            and exchange == (2 if n <= 6 else 32)
        )
        if n == 1:
            _require(cr == bytes(8) and ci != bytes(8))
            self.cookies[0] = ci
        elif n == 2:
            _require(cr != bytes(8))
            self.cookies[1] = cr
        _require(ci == self.cookies[0] and (n == 1 or cr == self.cookies[1]))
        if n == 7:
            self.start_quick(mid)
        _require(mid == self.mid)
        data = wire[28:]
        if n >= 5:
            data = _cbc(self.cipher, self.iv, data, False)
            self.iv = wire[-16:]
        types = (
            (1,)
            if n < 3
            else (4, 10)
            if n < 5
            else (5, 8)
            if n < 7
            else (8, 1, 10, 5, 5)
            if n < 9
            else (8,)
        )
        items = []
        for kind in types:
            _require(nxt == kind and len(data) >= 4)
            nxt, reserved, length = unpack("!BBH", data[:4])
            _require(not reserved and 4 <= length <= len(data))
            items.append(data[4:length])
            data = data[length:]
        _require(nxt == 0 and len(data) < (16 if n >= 5 else 1))
        i = 1 - self.role
        if n <= 2:
            _require(items[0] == _sa(self.p, xauth=self.xauth))
        elif n <= 4:
            _require(len(items[0]) == 128 and len(items[1]) == 32)
            self.public[i], self.nonces[i] = items
            self.derive()
        elif n <= 6:
            identity, tag = self.identity(i)
            _require(identity == items[0] and compare_digest(tag, items[1]))
        else:
            tail = ()
            if n != 9:
                self.spi[i] = items[1][16:20]
                self.quick[i] = items[2]
                _require(
                    len(self.spi[i]) == 4
                    and int.from_bytes(self.spi[i], "big") >= 256
                    and len(self.quick[i]) == 32
                )
                tail = self.quick_tail(i)
                _require(items[1:] == [v for _, v in tail])
            _require(compare_digest(items[0], self.proof(n, _chain(*tail))))
        self.stage = n

    def channel(self, destination):
        _require(self.stage == 9)
        n = _AES.get(self.p.esp, 24)
        size = 32 if self.p.integrity == "sha256" else 20
        spi = self.spi[destination]
        seed = b"\x03" + spi + b"".join(self.quick)
        material = _prf_stream(self.d, seed, n + size, self.hash)
        return _Esp(spi, material[:n], material[n:], self.p)


class _Esp:
    """RFC 4303 tunnel mode, ordered one-shot teaching traffic (no ESN)."""

    def __init__(self, spi, enc, auth, profile):
        self.spi = spi
        self.enc = enc
        self.auth = auth
        self.cipher = TripleDES(enc) if profile.esp == "3des" else algorithms.AES(enc)
        self.block = self.cipher.block_size // 8
        self.hash, self.tag = (
            (sha256, 16) if profile.integrity == "sha256" else (sha1, 12)
        )
        self.sequence = 0

    def seal(self, inner):
        self.sequence += 1
        iv = token_bytes(self.block)
        n = -(len(inner) + 2) % self.block
        data = inner + bytes(range(1, n + 1)) + bytes([n, 4])
        frame = (
            self.spi
            + pack("!I", self.sequence)
            + iv
            + _cbc(self.cipher, iv, data, True)
        )
        return frame + digest(self.auth, frame, self.hash)[: self.tag]

    def open(self, wire):
        b = self.block
        frame, tag = wire[: -self.tag], wire[-self.tag :]
        _require(len(frame) >= 8 + 2 * b and frame[:4] == self.spi)
        _require(compare_digest(tag, digest(self.auth, frame, self.hash)[: self.tag]))
        seq = int.from_bytes(frame[4:8], "big")
        _require(seq > self.sequence)
        data = _cbc(self.cipher, frame[8 : 8 + b], frame[8 + b :], False)
        n, next_header = data[-2:]
        _require(
            next_header == 4 and n < b and data[-n - 2 : -2] == bytes(range(1, n + 1))
        )
        self.sequence = seq
        return data[: -n - 2]


def _checksum(data):
    total = sum(unpack(f"!{len(data) // 2}H", data))
    while total > 65535:
        total = (total >> 16) + (total & 65535)
    return pack("!H", 65535 - total)


def _echo(direction, payload, addresses=_INSIDE, seq=1):
    msg = pack("!BBHHH", 0 if direction else 8, 0, 0, 1, seq) + payload
    msg = msg[:2] + _checksum(msg) + msg[4:]
    header = pack(
        "!BBHHHBBH4s4s",
        69,
        0,
        20 + len(msg),
        1,
        0,
        64,
        1,
        0,
        addresses[direction],
        addresses[1 - direction],
    )
    return header[:10] + _checksum(header) + header[12:] + msg


def run_tunnel(profile, authorize, trace=None):
    """Run one ephemeral pair. Nothing here consumes any actual project secret.

    authorize gates Quick Mode but is not a Cisco XAUTH/Mode Config exchange.
    The optional trace is solely an in-process independent test adapter,
    never set by an application route. No keys or frames in the result.
    """
    _require(supported(profile))
    psk = token_bytes(32)
    a, b = (_Peer(i, profile, psk) for i in (0, 1))
    result = {"main": 0, "quick": 0, "esp": [0, 0], "integrity": False, "replay": False}
    for n in range(1, 10):
        if n == 7 and authorize() is not True:
            return result
        sender, receiver = (a, b) if n % 2 else (b, a)
        wire = sender.send(n)
        stage = "main" if n <= 6 else "quick"
        receiver.receive(n, wire)
        if trace is not None:
            trace(stage, wire, {})
        result[stage] += 1
    payload = token_bytes(32)
    for i, (sender, receiver) in enumerate(((a, b), (b, a))):
        tx, rx = sender.channel(1 - i), receiver.channel(1 - i)
        inner = _echo(i, payload)
        payload = transfer(tx, rx, inner, trace)[28:]
        result["esp"][i] += 1
    result.update(integrity=True, replay=True)
    return result


def transfer(tx, rx, inner, trace=None):
    """One verified ESP frame with independent integrity and duplicate controls."""
    packet = tx.seal(inner)
    if trace is not None:
        trace(
            "esp",
            packet,
            {"encryption": tx.enc, "authentication": tx.auth, "inner": inner},
        )
    # Corrupt one disposable copy. Failure must not consume the authentic frame.
    try:
        rx.open(packet[:-1] + bytes([packet[-1] ^ 1]))
    except ValueError:
        pass
    else:
        raise ValueError("ESP integrity control failed")
    received = rx.open(packet)
    _require(received == inner)
    try:
        rx.open(packet)
    except ValueError:
        pass
    else:
        raise ValueError("ESP sequence control failed")
    return received
