// Only pseudonymous device indexes, bounded counters and fixed outcomes leave the worker.
// Never forward CLI, policy names, identifiers supplied by an endpoint, or account data.
type Id = (value: string) => string;
type Raw = Record<string, unknown>;
function choice(value: unknown, ...valid: string[]) {
  if (typeof value !== "string" || !valid.includes(value))
    throw Error("scenario");
  return value;
}
function flag(value: unknown) {
  if (typeof value !== "boolean") throw Error("flag");
  return value;
}
function counter(value: unknown, max = 65535) {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > max
  )
    throw Error("sequence");
  return value;
}
function stages(value: unknown, gated = false) {
  if (
    !Array.isArray(value) ||
    (value.length !== 3 && (gated || value.length !== 0))
  )
    throw Error("stages");
  return value.map((v: unknown) => {
    if (v === 0 || v === 1 || (gated && v === -1)) return v;
    throw Error("stage");
  });
}
function cryptoProfile(value: unknown) {
  if (value == null) return undefined;
  const p = value as Raw;
  const cipher = (v: unknown) =>
    choice(v, "aes128", "aes192", "aes256", "3des", "des", "unknown");
  const hash = (v: unknown) =>
    choice(v, "sha1", "sha256", "sha384", "sha512", "md5", "unknown");
  return {
    ike: choice(p.ike, "v1", "unknown"),
    auth: choice(p.auth, "psk", "rsa", "unknown"),
    cipher: cipher(p.cipher),
    group: p.group === 0 ? 0 : counter(p.group),
    hash: hash(p.hash),
    esp: cipher(p.esp),
    integrity: hash(p.integrity),
  };
}
// Echo identifiers are fresh lab payloads from OPL, never a captured frame.
function insidePath(value: unknown, id: Id, port: Id) {
  if (value == null) return undefined;
  const path = value as Raw;
  const nonnegative = (v: unknown, max: number) =>
    v === 0 ? 0 : counter(v, max);
  const marker = (v: unknown) => {
    if (typeof v !== "string" || !/^[a-f0-9]{32}$/.test(v))
      throw Error("probe");
    return v;
  };
  const missingFilter = (value: unknown) => {
    if (value == null) return undefined;
    const m = value as Raw;
    const name = port(String(m.port));
    if (!name) return undefined;
    return {
      device: id(String(m.device)),
      port: name,
      direction: choice(m.direction, "in", "out"),
    };
  };
  const patControl = (value: unknown) => {
    if (value == null) return undefined;
    const trial = value as Raw;
    return {
      exempt: choice(trial.exempt, "reply", "limited", "other"),
      restored: choice(trial.restored, "translated", "other"),
    };
  };
  if (!Array.isArray(path.probes) || path.probes.length > 3)
    throw Error("targets");
  return {
    capacity: counter(path.capacity, 65536),
    slot: nonnegative(path.slot, 65535),
    prefix: nonnegative(path.prefix, 32),
    probes: path.probes.map((p: Raw) => ({
      target: id(String(p.target)),
      patControl: patControl(p.patControl),
      missingFilter: missingFilter(p.missingFilter),
      kind: choice(p.kind, "server", "host"),
      state: choice(
        p.state,
        "reply",
        "no-route",
        "via-wan",
        "blocked",
        "return",
        "timeout",
        "translated",
        "limited",
      ),
      sent: nonnegative(p.sent, 2),
      arrived: nonnegative(p.arrived, 2),
      replies: nonnegative(p.replies, 1),
      replySeq: p.replySeq == null ? undefined : counter(p.replySeq, 2),
      nonce: marker(p.nonce),
      echo: p.echo == null ? undefined : marker(p.echo),
    })),
  };
}
export function verifiedAccess(source: any, id: Id, port: Id) {
  if (!source) return undefined;
  const optional = (v: unknown) =>
    v == null || v === "" ? undefined : id(String(v));
  try {
    if (source.radius.length > 12 || source.vpn.length > 12)
      throw Error("scenario cap");
    const radius = source.radius.map((r: Raw) => ({
      device: id(String(r.device)),
      list: counter(r.list, 2048),
      server: optional(r.server),
      boundary: optional(r.boundary),
      entry: choice(r.entry, "vpn", "line", "both", "unused"),
      service: choice(r.service, "ready", "off", "port", "client", "unknown"),
      path: choice(
        r.path,
        "roundtrip",
        "oneway",
        "unreached",
        "unknown",
        "limited",
      ),
      local: flag(r.local),
      users: flag(r.users),
      fallback: flag(r.fallback),
      accept: choice(r.accept, "permit", "untested"),
      reject: choice(r.reject, "deny", "untested"),
      timeout: choice(r.timeout, "local", "empty", "deny", "untested"),
    }));
    const vpn = source.vpn.map((v: Raw) => ({
      device: id(String(v.device)),
      sequence: counter(v.sequence),
      profile: cryptoProfile(v.profile),
      inside: insidePath(v.inside, id, port),
      kind: choice(v.kind, "remote", "site", "dynamic"),
      applied: flag(v.applied),
      ready: flag(v.ready),
      path: flag(v.path),
      port: v.port ? port(String(v.port)) || undefined : undefined,
      peer: optional(v.peer),
      acl: choice(v.acl, "ok", "missing", "absent", "unknown"),
      transforms: flag(v.transforms),
      aaa: flag(v.aaa),
      pool: flag(v.pool),
      state: choice(
        v.state,
        "draft",
        "down",
        "incomplete",
        "no-peer",
        "no-client",
        "unreachable",
        "indeterminate",
        "matched",
      ),
      loginList: v.loginList == null ? undefined : counter(v.loginList, 2048),
      trials: stages(v.trials),
      control: stages(v.control),
      gated: v.gated == null ? undefined : stages(v.gated, true),
    }));
    return { radius, vpn, limited: flag(source.limited) };
  } catch {
    // A missing optional experiment must not erase the baseline.
    return { radius: [], vpn: [], limited: true };
  }
}
