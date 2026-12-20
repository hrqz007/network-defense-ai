import test from "node:test";
import assert from "node:assert/strict";
import { redundancy, capabilities } from "./redundancy";
import { Network } from "./upstream/src/engine/network";
import { Switch } from "./upstream/src/engine/devices/switch";
import { parseXml } from "./upstream/src/interop/xml";

function snapshot(
  left: string[],
  right: string[],
  links: number[] = [],
  startup = false,
) {
  function dev(id: string, lines: string[], field = "RUNNINGCONFIG") {
    return (
      "<DEVICE><ENGINE><SAVE_REF_ID>" +
      id +
      "</SAVE_REF_ID><NAME>PrivateName</NAME><" +
      field +
      ">" +
      lines.map((s) => "<LINE>" + s + "</LINE>").join("") +
      "</" +
      field +
      "></ENGINE></DEVICE>"
    );
  }
  const wires = links
    .map(
      (i) =>
        "<LINK><CABLE><FROM>refA</FROM><TO>refB</TO><PORT>FastEthernet0/" +
        i +
        "</PORT><PORT>Fa0/" +
        i +
        "</PORT></CABLE></LINK>",
    )
    .join("");
  return parseXml(
    "<PACKETTRACER5><NETWORK><DEVICES>" +
      dev("refA", left) +
      dev("refB", right, startup ? "STARTUPCONFIG" : "RUNNINGCONFIG") +
      "</DEVICES><LINKS>" +
      wires +
      "</LINKS></NETWORK></PACKETTRACER5>",
  );
}

test("Pinned engine CLI and parallel-link control expose the limitations", () => {
  const x = capabilities();
  assert.deepEqual(x.hsrp, {
    status: "unsupported",
    configAccepted: 0,
    configTried: 8,
  });
  assert.equal(x.etherChannel.status, "lossy-configuration");
  assert.deepEqual(
    x.etherChannel.modes.map(({ mode }) => mode),
    ["active", "passive", "desirable", "auto", "on"],
  );
  x.etherChannel.modes.forEach(({ accepted, group, savedMode }, i) => {
    assert.equal(accepted, true);
    assert.equal(group, i + 1);
    assert.equal(savedMode, "active");
  });
  const shows = x.probes.filter((p) => p.command.startsWith("show "));
  assert.equal(shows.length, 5);
  assert.ok(shows.every((p) => !p.accepted && p.error));
  const c = x.etherChannel.control;
  assert.equal(c.timeMs, 75000);
  assert.equal(c.ports.length, 4);
  assert.ok(c.ports.every((p) => p.up && p.group === 1));
  assert.equal(c.parallel[0].length, 2);
  assert.equal(c.ports.filter((p) => p.stp === "blocking").length, 1);
  assert.equal(c.negotiatedBundles, null);
  assert.equal(c.hsrpRoles, null);
});

test("Observation never ticks or reconfigures the student's model and hides original names", () => {
  const net = new Network(),
    a = new Switch("originalA", "privateA", false, 2),
    b = new Switch("originalB", "privateB", false, 2);
  net.add(a);
  net.add(b);
  for (let i = 0; i < 2; i++) net.connect(a.ports[i], b.ports[i], "crossover");
  net.advance(75000);
  const before = JSON.stringify([a.cfg, b.cfg, net.time]);
  const result = redundancy(net);
  assert.equal(result.static, null);
  assert.equal(result.engine.parallel[0].length, 2);
  assert.equal(result.engine.ports.length, 0);
  assert.doesNotMatch(JSON.stringify(result), /original|private/i);
  assert.equal(before, JSON.stringify([a.cfg, b.cfg, net.time]));
});

test("Static wiring checks pair by actual ports without comparing locally chosen numbers", () => {
  const matrix = [
    ["active", "passive", "lacp-candidate"],
    ["passive", "passive", "both-passive"],
    ["auto", "desirable", "pagp-candidate"],
    ["auto", "auto", "both-auto"],
    ["on", "on", "static"],
    ["passive", "desirable", "mode-mismatch"],
    ["active", "on", "mode-mismatch"],
    ["active", "", "peer-command-not-found"],
  ];
  const ports = (end: number) =>
    matrix.flatMap((m, i) => [
      "interface Fa0/" + (i + 1),
      m[end] ? "channel-group " + (i + 1 + 10 * end) + " mode " + m[end] : "!",
      "!",
    ]);
  const result = redundancy(
    new Network(),
    snapshot(
      [...ports(0), "interface Fa0/20", "channel-group 1 mode on"],
      ports(1),
      matrix.map((_, i) => i + 1),
    ),
  );
  const x = result.static!;
  assert.deepEqual(
    x.channels.map((c) => c.pairing),
    matrix.map((m) => m[2]),
  );
  assert.equal(x.channels[0].a.group, 1);
  assert.equal(x.channels[0].b.group, 11);
  assert.deepEqual(
    x.unlinked.map((p) => p.port),
    ["FastEthernet0/20"],
  );
  assert.equal(x.memberLines, 16);
  assert.equal(x.unmatchedLines, 0);
  assert.equal(x.mixedPeers.length, 0);
  assert.equal(result.engine.negotiatedBundles, null);
});

test("Check split peer groups and retain unmatched configuration as unverified", () => {
  const root = snapshot(
    [
      "interface Fa0/1",
      "channel-group 2 mode on",
      "interface Fa0/2",
      "channel-group 2 mode on",
    ],
    [
      "channel-group 11 mode on",
      "interface Fa0/1",
      "channel-group 1 mode on",
      "interface Fa0/2",
      "channel-group 2 mode on",
    ],
    [1, 2],
  );
  const x = redundancy(new Network(), root).static!;
  assert.equal(x.unmatchedLines, 1);
  assert.deepEqual(x.mixedPeers, [
    { local: "pt0:2", targets: ["pt1:1", "pt1:2"] },
  ]);
});

test("HSRP peers are candidates, static conflicts do not produce Active/Standby states", () => {
  const root = snapshot(
    [
      "interface Vlan10",
      "ip address 192.0.2.1 255.255.255.0",
      "standby version 2",
      "standby 1 ip 192.0.2.254",
      "standby 1 priority 110",
      "standby 1 preempt",
      "standby 1 track Fa0/1",
      "interface Vlan33",
      "standby 3 ip 198.51.100.2",
      "shutdown",
    ],
    [
      "interface Vlan10",
      "ip address 192.0.2.2 255.255.255.0",
      "standby 1 ip 192.0.2.1",
    ],
    [],
    true,
  );
  const result = redundancy(new Network(), root);
  const [both, single] = result.static!.hsrp;
  assert.deepEqual(both.issues, [
    "vip-mismatch",
    "vip-equals-interface",
    "version-mismatch",
  ]);
  assert.deepEqual(
    both.peers.map((p) => [p.device, p.source, p.priority, p.preempt, p.track]),
    [
      ["pt0", "running", 110, true, true],
      ["pt1", "startup", 100, false, false],
    ],
  );
  assert.deepEqual(single.issues, [
    "peer-not-found",
    "missing-address",
    "shutdown",
  ]);
  assert.equal(result.engine.hsrpRoles, null);
  assert.doesNotMatch(
    JSON.stringify(result),
    /192\.0\.2|198\.51\.100|PrivateName|ref[AB]/,
  );
});
