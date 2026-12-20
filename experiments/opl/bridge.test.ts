import test from "node:test";
import assert from "node:assert/strict";
import { parseXml } from "./upstream/src/interop/xml";
import { convertPacketTracerXml } from "./upstream/src/interop/packettracer";
import { loadProject } from "./upstream/src/engine/project";
import { inspect, mapSource, restore } from "./bridge";
import { Router } from "./upstream/src/engine/devices/router";
import { Host } from "./upstream/src/engine/devices/host";

function element(lines: string[], ip: string, power = "true", kind = "Router") {
  return (
    "<DEVICE><ENGINE><TYPE>" +
    kind +
    "</TYPE><POWER>true</POWER><PORT><TYPE>eSerial</TYPE><POWER>" +
    power +
    "</POWER><IP>" +
    ip +
    "</IP><SUBNET>255.255.255.252</SUBNET></PORT><RUNNINGCONFIG>" +
    lines.map((l) => "<LINE>" + l + "</LINE>").join("") +
    "</RUNNINGCONFIG></ENGINE></DEVICE>"
  );
}
const cable =
  "<LINK><TYPE>eSerial</TYPE><CABLE><FROM>0</FROM><TO>1</TO><PORT>Serial0/1/0</PORT><PORT>Serial0/1/0</PORT><DCEDEV>1</DCEDEV><DCEPORT>Serial0/1/0</DCEPORT></CABLE></LINK>";
const build = (devices: string, links: string, scenario = false) => {
  const xml =
    "<PACKETTRACER5><VERSION>6.2</VERSION><NETWORK><DEVICES>" +
    devices +
    "</DEVICES><LINKS>" +
    links +
    "</LINKS></NETWORK></PACKETTRACER5>";
  const src = inspect(parseXml(xml));
  const { xml: alt, audit } = mapSource(src);
  const { net } = loadProject(convertPacketTracerXml(alt).project);
  restore(net, src, audit, scenario);
  return { net, audit };
};
function serial(mode: string) {
  const a = element(
    [
      "interface Serial0/1/0",
      "ip address 192.0.2.1 255.255.255.252",
      mode === "down" ? "shutdown" : "!",
      "interface Vlan1",
      "no ip address",
      "shutdown",
      "!",
    ],
    "192.0.2.1",
    mode === "off" ? "false" : "true",
  );
  const b = element(
    [
      "interface Serial0/1/0",
      "ip address 192.0.2.2 255.255.255.252",
      "clock rate 64000",
      "!",
    ],
    "192.0.2.2",
  );
  return build(a + b, cable);
}
test("serial direction, omitted no shutdown and Vlan1 isolation", () => {
  const { net, audit } = serial("normal");
  assert.equal(audit.serialDirection, 1);
  assert.equal(audit.poweredPorts, 2);
  assert.equal([...net.links.values()][0].a.device.id, "pt1");
  assert.equal(
    (net.devices.get("pt0") as Router).stack
      .routingTable()
      .filter((r) => r.code === "C").length,
    1,
  );
});
test("explicit shutdown and port power take precedence", () => {
  for (const mode of ["down", "off"])
    assert.equal(
      (serial(mode).net.devices.get("pt0") as Router).stack.activeIfs().length,
      0,
    );
});
test("an unconfigured PC does not imply DHCP", () => {
  const x = build(element([], "", "true", "Pc"), "", true);
  assert.equal((x.net.devices.get("pt0") as Host).ipConfig.mode, "static");
  assert.equal(x.audit.inferredDhcp.length, 0);
});
test("missing network rejected", () =>
  assert.throws(() => inspect(parseXml("<PACKETTRACER5/>"))));
