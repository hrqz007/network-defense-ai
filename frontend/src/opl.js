/*! OpenPacketLab teaching engine · Apache-2.0 · Copyright 2026 The OpenPacketLab contributors · Modified 2026 BTTC Network Teaching Team. See accompanying NOTICE and licenses. */
// src/engine/addr.ts
var e = "ff:ff:ff:ff:ff:ff", t = "0.0.0.0", n = "255.255.255.255";
function r(e) {
	if (!e) return !1;
	let t = e.trim().split(".");
	return t.length === 4 && t.every((e) => /^\d{1,3}$/.test(e) && Number(e) <= 255);
}
function i(e) {
	let t = e.split(".").map(Number);
	return (t[0] << 24 >>> 0) + (t[1] << 16) + (t[2] << 8) + t[3];
}
function a(e) {
	return e >>>= 0, [
		e >>> 24 & 255,
		e >>> 16 & 255,
		e >>> 8 & 255,
		e & 255
	].join(".");
}
function o(e) {
	return e <= 0 ? "0.0.0.0" : a(0xffffffff << 32 - e >>> 0);
}
function s(e) {
	let t = i(e), n = 0;
	for (; t & 0x80000000;) n++, t = t << 1 >>> 0;
	return n;
}
function c(e) {
	if (!r(e)) return !1;
	let t = ~i(e) >>> 0;
	return (t + 1 & t) === 0;
}
function l(e) {
	return a(~i(e) >>> 0);
}
function u(e, t) {
	return a((i(e) & i(t)) >>> 0);
}
function d(e, t) {
	return a((i(e) & i(t) | ~i(t) >>> 0) >>> 0);
}
function f(e, t, n) {
	let r = i(n);
	return (i(e) & r) >>> 0 == (i(t) & r) >>> 0;
}
function p(e, t, n) {
	return f(e, t, n);
}
function m(e, t, n) {
	let r = ~i(n) >>> 0;
	return (i(e) & r) >>> 0 == (i(t) & r) >>> 0;
}
function h(e) {
	let t = Number(e.split(".")[0]);
	return t < 128 ? "255.0.0.0" : t < 192 ? "255.255.0.0" : "255.255.255.0";
}
function g(e) {
	let t = Number(e.split(".")[0]);
	return t >= 224 && t <= 239;
}
function _(e) {
	return /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(e) || /^([0-9a-f]{4}\.){2}[0-9a-f]{4}$/i.test(e);
}
function v(e) {
	return e.replace(/[^0-9a-f]/gi, "").toLowerCase().match(/.{2}/g).join(":");
}
function y(e) {
	let t = e.replace(/:/g, "");
	return `${t.slice(0, 4)}.${t.slice(4, 8)}.${t.slice(8, 12)}`;
}
var b = {
	counter: 1,
	used: /* @__PURE__ */ new Set()
};
function x(e, t) {
	let n = b;
	b = e;
	try {
		return t();
	} finally {
		b = n;
	}
}
function S() {
	for (;;) {
		let e = Math.floor(Math.random() * 0xffffff), t = b.counter++, n = [
			2,
			80,
			e >> 16 & 255,
			e >> 8 & 255,
			t >> 8 & 255,
			t & 255
		].map((e) => e.toString(16).padStart(2, "0")).join(":");
		if (!b.used.has(n)) return b.used.add(n), n;
	}
}
function C(e) {
	b.used.add(e);
}
// src/engine/packets.ts
var w = 1;
function T(e) {
	let t = e.vlan === void 0 ? 0 : 4, n = 46, r = e.payload;
	if (r.kind === "ipv4") {
		let e = r.payload, t = 8;
		t = e.kind === "icmp" ? 8 + (e.type === "echo-request" || e.type === "echo-reply" ? e.size ?? 32 : 28) : e.kind === "udp" ? 8 + (e.data.kind === "raw" ? Math.min(e.data.text.length, 1472) : e.data.kind === "dhcp" ? 300 : e.data.kind === "syslog" ? e.data.text.length + 8 : 60) : e.kind === "tcp" ? 20 + Math.min(e.data?.length ?? 0, 1460) : 60, n = Math.max(46, 20 + t);
	}
	return 14 + n + 4 + t;
}
function E() {
	return w++;
}
var D = 1;
function O() {
	return {
		uid: w,
		ipId: D
	};
}
function k(e) {
	w = e.uid, D = e.ipId;
}
function A() {
	return D = D + 1 & 65535, D;
}
function j(e) {
	let t = e.payload;
	switch (t.kind) {
		case "arp": return "ARP";
		case "bpdu": return "STP";
		case "channel": return t.protocol;
		case "lldp": return "LLDP";
		case "ipv4": {
			let e = t.payload;
			if (e.kind === "icmp") return "ICMP";
			if (e.kind === "ospf") return "OSPF";
			if (e.kind === "eigrp") return "EIGRP";
			if (e.kind === "tcp") return e.srcPort === 80 || e.dstPort === 80 ? "HTTP" : e.srcPort === 443 || e.dstPort === 443 ? "HTTPS" : e.srcPort === 23 || e.dstPort === 23 ? "Telnet" : e.srcPort === 22 || e.dstPort === 22 ? "SSH" : e.srcPort === 21 || e.dstPort === 21 ? "FTP" : "TCP";
			let n = e.data;
			return n.kind === "dhcp" ? "DHCP" : n.kind === "dns" ? "DNS" : n.kind === "rip" ? "RIP" : n.kind === "tftp" ? "TFTP" : n.kind === "syslog" ? "Syslog" : "UDP";
		}
	}
}
function ee(e) {
	let t = e.payload;
	switch (t.kind) {
		case "arp": return t.op === "request" ? `Who has ${t.targetIp}? Tell ${t.senderIp}` : `${t.senderIp} is at ${t.senderMac}`;
		case "bpdu": return `Root ${t.rootId} cost ${t.rootCost}${t.tcn ? " (TCN)" : ""}`;
		case "channel": return t.protocol + (t.response ? " response " : " hello ") + t.mode + " group " + t.group;
		case "lldp": return `${t.systemName} port ${t.portId}`;
		case "ipv4": {
			let e = t.payload, n = `${t.src} → ${t.dst}`;
			if (e.kind === "icmp") return `${n} ${e.type}${e.type === "dest-unreachable" ? ` code ${e.code}` : ""} seq ${e.seq}`;
			if (e.kind === "ospf") return `${n} OSPF ${e.type} rid ${e.routerId}`;
			if (e.kind === "eigrp") return `${n} EIGRP AS ${e.asn} ${e.type}${e.routes ? ` (${e.routes.length} routes)` : ""}`;
			if (e.kind === "tcp") {
				let t = Object.entries(e.flags).filter(([, e]) => e).map(([e]) => e.toUpperCase()).join(",");
				return `${n} :${e.srcPort}→:${e.dstPort} [${t}]${e.data ? " " + e.data.split("\n")[0].slice(0, 40) : ""}`;
			}
			let r = e.data;
			return r.kind === "dhcp" ? `DHCP ${r.type.toUpperCase()}${r.yourIp ? " " + r.yourIp : ""}` : r.kind === "dns" ? r.response ? `DNS reply ${r.name} → ${r.answers.map((e) => e.value).join(", ") || r.rcode}` : `DNS query ${r.name}` : r.kind === "rip" ? `RIPv2 ${r.command} (${r.routes.length} routes)` : `${n} UDP :${e.srcPort}→:${e.dstPort}`;
		}
	}
}
// src/engine/network.ts
var M = class {
	a = [];
	get size() {
		return this.a.length;
	}
	peek() {
		return this.a[0];
	}
	push(e) {
		let t = this.a;
		t.push(e);
		let n = t.length - 1;
		for (; n > 0;) {
			let e = n - 1 >> 1;
			if (te(t[n], t[e])) [t[n], t[e]] = [t[e], t[n]], n = e;
			else break;
		}
	}
	pop() {
		let e = this.a;
		if (!e.length) return;
		let t = e[0], n = e.pop();
		if (e.length) {
			e[0] = n;
			let t = 0;
			for (;;) {
				let n = 2 * t + 1, r = n + 1, i = t;
				if (n < e.length && te(e[n], e[i]) && (i = n), r < e.length && te(e[r], e[i]) && (i = r), i === t) break;
				[e[t], e[i]] = [e[i], e[t]], t = i;
			}
		}
		return t;
	}
	items() {
		return this.a;
	}
	clear() {
		this.a = [];
	}
};
function te(e, t) {
	return e.time < t.time || e.time === t.time && e.seq < t.seq;
}
function ne(e = 0) {
	return {
		inPackets: 0,
		inBytes: 0,
		inBroadcasts: 0,
		outPackets: 0,
		outBytes: 0,
		inErrors: 0,
		crc: 0,
		runts: 0,
		giants: 0,
		inputDrops: 0,
		outErrors: 0,
		collisions: 0,
		lateCollisions: 0,
		resets: 0,
		lastClear: e
	};
}
var re = {
	emi: {
		label: "Interference (EMI)",
		description: "Unshielded cable run next to power lines or fluorescent lights. Some frames arrive corrupted (CRC errors).",
		every: 5,
		runts: !1
	},
	attenuation: {
		label: "Too long (attenuation)",
		description: "Copper run longer than 100 m. The signal is too weak by the far end, so frames fail their CRC check.",
		every: 4,
		runts: !1
	},
	"bad-termination": {
		label: "Bad termination",
		description: "Poorly crimped or untwisted connector. Frames are cut short (runts) or fail their CRC check.",
		every: 3,
		runts: !0
	},
	crosstalk: {
		label: "Crosstalk (split pair)",
		description: "Wires paired incorrectly in the connector, so signals bleed between pairs (NEXT). CRC errors and runts.",
		every: 4,
		runts: !0
	}
}, N = class {
	device;
	name;
	short;
	media;
	speed;
	mac;
	mdi;
	link;
	adminUp = !0;
	description = "";
	speedSetting = "auto";
	duplexSetting = "auto";
	halfOnly = !1;
	autoMdix;
	mtu = 1500;
	stats = ne();
	stpState = "forwarding";
	constructor(e, t, n, r, i, a = S()) {
		this.device = e, this.name = t, this.short = n, this.media = r, this.speed = i, this.mac = a, C(a);
	}
	get peer() {
		if (this.link) return this.link.a === this ? this.link.b : this.link.a;
	}
	get isUp() {
		return !!this.link && this.link.isUp && this.adminUp;
	}
	get oper() {
		if (!this.link) return {
			speed: this.speed,
			duplex: this.halfOnly ? "half" : "full"
		};
		let e = ae(this.link);
		return this === this.link.a ? e.a : e.b;
	}
	get light() {
		return this.link ? this.isUp ? this.stpState === "blocking" || this.stpState === "listening" || this.stpState === "learning" ? "amber" : "green" : "red" : "off";
	}
}, ie = class {
	id;
	a;
	b;
	cable;
	fault;
	frames = 0;
	constructor(e, t, n, r) {
		this.id = e, this.a = t, this.b = n, this.cable = r;
	}
	get compatible() {
		return se(this.cable, this.a, this.b);
	}
	get speedMismatch() {
		return ae(this).speedMismatch;
	}
	get duplexMismatch() {
		let e = ae(this);
		return !e.speedMismatch && e.a.duplex !== e.b.duplex;
	}
	get isUp() {
		return this.compatible && this.a.adminUp && this.b.adminUp && this.a.device.powered && this.b.device.powered && this.a.device.portPhysicallyUp(this.a) && this.b.device.portPhysicallyUp(this.b) && !this.speedMismatch;
	}
	get delay() {
		let e = Math.min(this.a.speed, this.b.speed);
		return this.cable === "serial" ? 4 : this.cable === "wireless" ? 2 : e >= 1e3 ? .2 : e >= 100 ? .5 : 1;
	}
	other(e) {
		return e === this.a ? this.b : this.a;
	}
};
function ae(e) {
	let { a: t, b: n } = e;
	if (e.cable !== "straight" && e.cable !== "crossover") {
		let e = Math.min(t.speed, n.speed);
		return {
			a: {
				speed: e,
				duplex: "full"
			},
			b: {
				speed: e,
				duplex: "full"
			},
			speedMismatch: !1
		};
	}
	let r = Math.min(t.speed, n.speed), i = (e) => e.speedSetting === "auto" && e.duplexSetting === "auto", a = (e) => e.speedSetting === "auto" ? r : Math.min(e.speedSetting, e.speed), o = (e, t, n) => e.halfOnly ? "half" : n === "auto" ? t >= 1e3 ? "full" : "half" : n;
	if (i(t) && i(n)) {
		let e = t.halfOnly || n.halfOnly ? "half" : "full";
		return {
			a: {
				speed: r,
				duplex: e
			},
			b: {
				speed: r,
				duplex: e
			},
			speedMismatch: !1
		};
	}
	if (i(t) !== i(n)) {
		let e = i(t) ? t : n, r = i(t) ? n : t, s = a(r), c = {
			speed: s,
			duplex: o(r, s, r.duplexSetting)
		}, l = {
			speed: s,
			duplex: o(e, s, "auto")
		}, u = s > e.speed || s > r.speed;
		return e === t ? {
			a: l,
			b: c,
			speedMismatch: u
		} : {
			a: c,
			b: l,
			speedMismatch: u
		};
	}
	let s = a(t), c = a(n);
	return {
		a: {
			speed: s,
			duplex: o(t, s, t.duplexSetting)
		},
		b: {
			speed: c,
			duplex: o(n, c, n.duplexSetting)
		},
		speedMismatch: s !== c
	};
}
function P(e) {
	return e === "straight" || e === "crossover" ? "copper" : e === "fiber" ? "fiber" : e === "serial" ? "serial" : e === "console" ? "console" : "wireless";
}
function oe(e, t) {
	let n = P(e);
	return e === "console" ? t.media === "console" || t.media === "copper" && t.device.isHost : t.media === n;
}
function se(e, t, n) {
	if (!oe(e, t) || !oe(e, n)) return !1;
	if (e === "straight" || e === "crossover") {
		let r = (t.mdi ?? t.device.mdi) === (n.mdi ?? n.device.mdi), i = (e) => (e.autoMdix ?? e.device.autoMdix) && e.speedSetting === "auto" && e.duplexSetting === "auto";
		return i(t) || i(n) ? !0 : e === "crossover" ? r : !r;
	}
	return e !== "console" || t.media === "console" || n.media === "console";
}
var ce = class {
	id;
	hostname;
	net;
	ports = [];
	powered = !0;
	x = 0;
	y = 0;
	consoleLog = [];
	consoleListeners = /* @__PURE__ */ new Set();
	mdi = "mdi";
	autoMdix = !1;
	isHost = !1;
	constructor(e, t) {
		this.id = e, this.hostname = t;
	}
	get label() {
		return this.hostname;
	}
	onLinkChange(e) {}
	start() {}
	stop() {}
	portPhysicallyUp(e) {
		return !0;
	}
	port(e) {
		let t = e.toLowerCase();
		return this.ports.find((e) => e.name.toLowerCase() === t || e.short.toLowerCase() === t);
	}
	send(e, t) {
		this.net?.transmit(e, t);
	}
	schedule(e, t) {
		return this.net?.schedule(e, t, this.id);
	}
	every(e, t, n = 0) {
		let r = () => {
			this.powered && this.net && (t(), this.schedule(e + Math.random() * n, r));
		};
		this.schedule(Math.random() * Math.min(e, 1e3) + 1, r);
	}
	log(e) {
		let t = {
			time: this.net?.time ?? 0,
			text: e
		};
		this.consoleLog.push(t), this.consoleLog.length > 500 && this.consoleLog.splice(0, this.consoleLog.length - 500);
		for (let t of this.consoleListeners) t(e);
	}
	drop(e, t) {
		this.net?.recordDrop(this, e, t);
	}
	setPower(e) {
		if (e !== this.powered) {
			this.powered = e, e || this.stop();
			for (let e of this.ports) e.link && this.net?.linkChanged(e.link);
			e && this.start();
		}
	}
}, le = class {
	time = 0;
	devices = /* @__PURE__ */ new Map();
	links = /* @__PURE__ */ new Map();
	heap = new M();
	seq = 0;
	txSeq = 0;
	listeners = /* @__PURE__ */ new Set();
	inFlight = /* @__PURE__ */ new Map();
	stormWarning = !1;
	maxInFlight = 4e3;
	on(e) {
		return this.listeners.add(e), () => this.listeners.delete(e);
	}
	emit(e) {
		for (let t of this.listeners) t(e);
	}
	add(e) {
		this.devices.set(e.id, e), e.net = this, e.powered && e.start(), this.emit({ type: "topology" });
	}
	remove(e) {
		let t = this.devices.get(e);
		if (t) {
			for (let e of t.ports) e.link && this.disconnect(e.link.id);
			t.stop(), this.devices.delete(e), this.clearOwner(e), t.net = void 0, this.emit({ type: "topology" });
		}
	}
	connect(e, t, n, r = `l${Math.random().toString(36).slice(2, 10)}`) {
		if (e.link || t.link) throw Error("Port already in use");
		if (!e.device.ports.includes(e) || !t.device.ports.includes(t)) throw Error("Use physical ports for a cable");
		if (e === t) throw Error("Cannot connect a port to itself");
		let i = new ie(r, e, t, n);
		return e.link = i, t.link = i, this.links.set(r, i), this.linkChanged(i), this.emit({ type: "topology" }), i;
	}
	disconnect(e) {
		let t = this.links.get(e);
		t && (this.links.delete(e), t.a.link = void 0, t.b.link = void 0, t.a.device.onLinkChange(t.a), t.b.device.onLinkChange(t.b), this.emit({
			type: "link",
			link: t
		}), this.emit({ type: "topology" }));
	}
	linkChanged(e) {
		e.a.device.onLinkChange(e.a), e.b.device.onLinkChange(e.b), this.emit({
			type: "link",
			link: e
		});
	}
	schedule(e, t, n) {
		let r = {
			time: this.time + Math.max(0, e),
			seq: this.seq++,
			fn: t,
			owner: n
		};
		return this.heap.push(r), { cancel: () => r.cancelled = !0 };
	}
	clearOwner(e) {
		for (let t of this.heap.items()) t.owner === e && (t.cancelled = !0);
	}
	transmit(e, t) {
		let n = e.link;
		if (!n || !e.isUp) return;
		if (this.inFlight.size >= this.maxInFlight && t.type !== "stp") {
			this.stormWarning || (this.stormWarning = !0, e.device.log("%SIM-4-STORM: Too many frames in flight, possible broadcast storm. Frames are being discarded."));
			return;
		}
		let r = n.other(e), i = T(t);
		e.stats.outPackets++, e.stats.outBytes += i;
		let a = {
			id: ++this.txSeq,
			time: this.time,
			arrive: this.time + n.delay,
			linkId: n.id,
			from: e.device.id,
			fromPort: e.name,
			to: r.device.id,
			toPort: r.name,
			frame: t,
			proto: j(t),
			summary: ee(t),
			status: "in-flight"
		};
		this.inFlight.set(a.id, a), this.emit({
			type: "tx",
			tx: a
		});
		let o = {
			time: a.arrive,
			seq: this.seq++,
			tx: a,
			fn: () => {
				if (this.inFlight.delete(a.id), !this.links.has(n.id) || !n.isUp || !r.isUp) {
					a.status = "lost", this.emit({
						type: "delivered",
						tx: a
					});
					return;
				}
				let o = this.impair(n, e, r, t, i);
				o ? (a.status = "lost", this.emit({
					type: "delivered",
					tx: a
				}), r.device.powered && r.device.drop(t, o)) : (r.stats.inPackets++, r.stats.inBytes += i, t.dst === "ff:ff:ff:ff:ff:ff" && r.stats.inBroadcasts++, a.status = "delivered", this.emit({
					type: "delivered",
					tx: a
				}), r.device.powered && r.device.receive(r, t));
			}
		};
		this.heap.push(o);
	}
	impair(e, t, n, r, i) {
		if (e.frames++, e.duplexMismatch && e.frames % 4 == 0) {
			let n = ae(e), r = n.a.duplex === "half" ? e.a : e.b, i = e.other(r);
			return r.stats.collisions++, r.stats.lateCollisions++, t === r && r.stats.outErrors++, i.stats.runts++, i.stats.crc++, i.stats.inErrors++, `Late collision: duplex mismatch between ${e.a.device.hostname} ${e.a.short} (${n.a.duplex}) and ${e.b.device.hostname} ${e.b.short} (${n.b.duplex})`;
		}
		if (e.fault) {
			let t = re[e.fault];
			if (e.frames % t.every === 0) {
				n.stats.inErrors++;
				let r = t.runts && Math.floor(e.frames / t.every) % 2 == 1;
				return r ? n.stats.runts++ : n.stats.crc++, r ? `Runt: frame cut short by the cable (${t.label.toLowerCase()})` : `CRC error: frame corrupted on the cable (${t.label.toLowerCase()})`;
			}
		}
		if ((n.media === "copper" || n.media === "fiber") && i > n.mtu + 18 + (r.vlan === void 0 ? 0 : 4)) return n.stats.giants++, n.stats.inErrors++, `Giant: ${i}-byte frame is larger than ${n.short} accepts (MTU ${n.mtu})`;
	}
	recordDrop(e, t, n) {
		this.emit({
			type: "drop",
			drop: {
				id: ++this.txSeq,
				time: this.time,
				device: e.id,
				frame: t,
				proto: j(t),
				reason: n
			}
		});
	}
	runUntil(e, t = 2e5) {
		let n = 0;
		for (;;) {
			let r = this.heap.peek();
			if (!r || r.time > e || n >= t) break;
			this.heap.pop(), r.cancelled || (this.time = Math.max(this.time, r.time), r.fn(), n++);
		}
		return n < t && (this.time = Math.max(this.time, e)), this.inFlight.size < this.maxInFlight / 2 && (this.stormWarning = !1), n;
	}
	advance(e) {
		return this.runUntil(this.time + e);
	}
	step(e, t = 12e4) {
		let n = this.time + t, r = [];
		for (;;) {
			let t = this.heap.peek();
			if (!t || t.time > n || r.length && t.time > r[0].arrive) break;
			this.heap.pop(), t.cancelled || (this.time = Math.max(this.time, t.time), t.fn(), t.tx && e(t.tx) && r.push(t.tx));
		}
		return r;
	}
	nextEventTime() {
		let e;
		for (let t of this.heap.items()) !t.cancelled && (e === void 0 || t.time < e) && (e = t.time);
		return e;
	}
	clearQueue() {
		this.heap.clear(), this.inFlight.clear();
	}
	findDeviceByName(e) {
		let t = e.toLowerCase();
		for (let e of this.devices.values()) if (e.hostname.toLowerCase() === t) return e;
	}
}, ue = 144e5, de = class {
	owner;
	forwarding;
	interfaces;
	arp = /* @__PURE__ */ new Map();
	pending = /* @__PURE__ */ new Map();
	staticRoutes = [];
	dynamic = /* @__PURE__ */ new Map();
	defaultGateway;
	udp = /* @__PURE__ */ new Map();
	tcp = /* @__PURE__ */ new Map();
	echo = /* @__PURE__ */ new Map();
	tcpClients = /* @__PURE__ */ new Map();
	nextPort = 49152 + Math.floor(Math.random() * 1e3);
	hooks = {};
	dropOnArpMiss = !1;
	groups = /* @__PURE__ */ new Set();
	lastUnreach = 0;
	constructor(e, t, n) {
		this.owner = e, this.forwarding = t, this.interfaces = n;
	}
	get now() {
		return this.owner.net?.time ?? 0;
	}
	reset() {
		this.arp.clear(), this.pending.clear(), this.echo.clear(), this.tcpClients.clear();
		for (let e of this.dynamic.keys()) this.dynamic.set(e, []);
	}
	ifByName(e) {
		let t = e.toLowerCase();
		return this.interfaces().find((e) => e.name.toLowerCase() === t);
	}
	activeIfs() {
		return this.interfaces().filter((e) => e.ip && e.mask && e.isUp());
	}
	isLocalIp(e) {
		return this.interfaces().some((t) => t.ip === e);
	}
	connectedRoutes() {
		let e = [];
		for (let t of this.activeIfs()) {
			let n = s(t.mask);
			e.push({
				code: "C",
				network: u(t.ip, t.mask),
				mask: t.mask,
				prefix: n,
				ad: 0,
				metric: 0,
				iface: t.name
			}), this.forwarding && e.push({
				code: "L",
				network: t.ip,
				mask: "255.255.255.255",
				prefix: 32,
				ad: 0,
				metric: 0,
				iface: t.name
			});
		}
		return e;
	}
	routingTable() {
		let e = this.connectedRoutes(), t = [...e];
		for (let n of this.staticRoutes) {
			let r = s(n.mask);
			if (n.iface) {
				let e = this.ifByName(n.iface);
				if (!e || !e.isUp()) continue;
			} else if (n.nextHop && !this.resolveNextHop(n.nextHop, e, 0)) continue;
			t.push({
				code: "S",
				network: u(n.network, n.mask),
				mask: n.mask,
				prefix: r,
				ad: n.ad,
				metric: 0,
				nextHop: n.nextHop,
				iface: n.iface,
				candidateDefault: r === 0
			});
		}
		for (let e of this.dynamic.values()) t.push(...e);
		let n = /* @__PURE__ */ new Map();
		for (let e of t) {
			let t = `${e.network}/${e.prefix}`, r = n.get(t);
			!r || e.ad < r[0].ad || e.ad === r[0].ad && e.metric < r[0].metric ? n.set(t, [e]) : e.ad === r[0].ad && e.metric === r[0].metric && e.code !== "C" && e.code !== "L" && r.push(e);
		}
		let r = [...n.values()].flat();
		return r.sort((e, t) => i(e.network) - i(t.network) || e.prefix - t.prefix), r;
	}
	resolveNextHop(e, t, n) {
		for (let n of t) if (n.code === "C" && p(e, n.network, n.mask)) return n;
	}
	lookup(e) {
		let n = this.routingTable(), r = [];
		for (let t of n) t.code !== "L" && p(e, t.network, t.mask) && (r.length && t.prefix > r[0].prefix && (r.length = 0), r.length && t.prefix !== r[0].prefix || r.push(t));
		if (!r.length && !this.forwarding && this.defaultGateway) {
			let e = n.find((e) => e.code === "C" && p(this.defaultGateway, e.network, e.mask));
			if (e) {
				let n = this.ifByName(e.iface);
				return {
					route: {
						code: "S",
						network: t,
						mask: t,
						prefix: 0,
						ad: 1,
						metric: 0,
						nextHop: this.defaultGateway
					},
					iface: n,
					nextHop: this.defaultGateway
				};
			}
		}
		let a = r.length > 1 ? i(e) % r.length : 0;
		for (let t = 0; t < r.length; t++) {
			let i = this.resolveRoute(r[(a + t) % r.length], e, n, 0);
			if (i?.iface.isUp()) return i;
		}
	}
	resolveRoute(e, t, n, r) {
		if (e.code === "C" || e.iface && !e.nextHop) {
			let n = this.ifByName(e.iface);
			return n ? {
				route: e,
				iface: n,
				nextHop: t
			} : void 0;
		}
		if (!e.nextHop || r > 4) return;
		if (e.iface) {
			let t = this.ifByName(e.iface);
			return t ? {
				route: e,
				iface: t,
				nextHop: e.nextHop
			} : void 0;
		}
		let i;
		for (let t of n) t.code !== "L" && t !== e && p(e.nextHop, t.network, t.mask) && (!i || t.prefix > i.prefix) && (i = t);
		if (!i) return;
		if (i.code === "C") {
			let t = this.ifByName(i.iface);
			return t ? {
				route: e,
				iface: t,
				nextHop: e.nextHop
			} : void 0;
		}
		let a = this.resolveRoute(i, e.nextHop, n, r + 1);
		return a ? {
			route: e,
			iface: a.iface,
			nextHop: a.nextHop
		} : void 0;
	}
	send(t, n = {}) {
		if (this.isLocalIp(t.dst)) {
			let e = this.interfaces().find((e) => e.ip === t.dst), n = {
				...t,
				src: t.src || t.dst
			};
			return this.owner.schedule(.01, () => this.deliverLocal(e, n)), !0;
		}
		if (t.dst === "255.255.255.255" || n.iface) {
			let r = n.iface ?? this.activeIfs()[0] ?? this.interfaces().find((e) => e.isUp());
			if (!r) return !1;
			let i = {
				...t,
				src: t.src || r.ip || "0.0.0.0"
			};
			return t.dst === "255.255.255.255" || r.ip && r.mask && t.dst === d(r.ip, r.mask) ? this.emitFrame(r, e, i) : g(t.dst) ? this.emitFrame(r, fe(t.dst), i) : this.resolveAndSend(r, n.nextHop ?? t.dst, i);
		}
		if (g(t.dst)) {
			let e = !1;
			for (let n of this.activeIfs()) e = this.emitFrame(n, fe(t.dst), {
				...t,
				src: t.src || n.ip
			}) || e;
			return e;
		}
		let r = this.lookup(t.dst);
		if (!r) return !1;
		let i = {
			...t,
			src: t.src || r.iface.ip || "0.0.0.0"
		};
		return this.hooks.filter && !this.hooks.filter("out", r.iface, i) || this.hooks.postRoute && (i = this.hooks.postRoute(null, r.iface, i), !i) ? !1 : r.iface.ip && r.iface.mask && i.dst === d(r.iface.ip, r.iface.mask) ? this.emitFrame(r.iface, e, i) : this.resolveAndSend(r.iface, r.nextHop, i);
	}
	emitFrame(e, t, n) {
		return e.isUp() ? (e.output({
			uid: E(),
			src: e.mac,
			dst: t,
			type: "ipv4",
			payload: n
		}), !0) : !1;
	}
	resolveAndSend(t, n, r) {
		if (t.pointToPoint) return this.emitFrame(t, e, r);
		let i = this.arp.get(n);
		if (i && i.iface === t.name && (i.static || this.now - i.time < ue)) return this.emitFrame(t, i.mac, r);
		let a = `${t.name}|${n}`, o = this.pending.get(a);
		if (o) return this.dropOnArpMiss ? this.owner.drop({
			uid: 0,
			src: t.mac,
			dst: e,
			type: "ipv4",
			payload: r
		}, "ARP resolution in progress") : o.packets.push(r), !0;
		let s = {
			iface: t,
			packets: this.dropOnArpMiss ? [] : [r],
			tries: 0
		};
		return this.dropOnArpMiss && this.owner.drop({
			uid: 0,
			src: t.mac,
			dst: e,
			type: "ipv4",
			payload: r
		}, "Packet dropped while resolving ARP"), this.pending.set(a, s), this.sendArpRequest(t, n, a), !0;
	}
	sendArpRequest(t, n, r) {
		let i = this.pending.get(r);
		if (!i) return;
		i.tries++;
		let a = {
			kind: "arp",
			op: "request",
			senderMac: t.mac,
			senderIp: t.ip ?? "0.0.0.0",
			targetMac: "00:00:00:00:00:00",
			targetIp: n
		};
		t.isUp() && t.output({
			uid: E(),
			src: t.mac,
			dst: e,
			type: "arp",
			payload: a
		}), this.owner.schedule(1e3, () => {
			let a = this.pending.get(r);
			if (a && a === i) {
				if (i.tries >= 3) {
					this.pending.delete(r);
					for (let r of i.packets) this.owner.drop({
						uid: 0,
						src: t.mac,
						dst: e,
						type: "ipv4",
						payload: r
					}, `ARP for ${n} failed`);
				} else this.sendArpRequest(t, n, r);
			}
		});
	}
	gratuitousArp(t) {
		t.ip && t.isUp() && t.output({
			uid: E(),
			src: t.mac,
			dst: e,
			type: "arp",
			payload: {
				kind: "arp",
				op: "request",
				senderMac: t.mac,
				senderIp: t.ip,
				targetMac: "00:00:00:00:00:00",
				targetIp: t.ip
			}
		});
	}
	receive(e, t) {
		if (t.dst !== "ff:ff:ff:ff:ff:ff" && t.dst !== e.mac && !this.hooks.virtualFrame?.(e, t.dst) && !t.dst.startsWith("01:00:5e")) {
			this.owner.drop(t, "Frame not addressed to this interface");
			return;
		}
		let n = t.payload;
		if (n.kind === "arp") return this.handleArp(e, n);
		n.kind === "ipv4" && this.handleIp(e, n, t);
	}
	handleArp(e, t) {
		let n = this.hooks.virtualAddress?.(e, t.targetIp), r = !!n || e.ip && t.targetIp === e.ip;
		if (!r && t.op === "reply" && t.targetMac === e.mac) {
			let n = `${e.name}|${t.senderIp}`, r = this.pending.get(n);
			r?.packets.length && (r.packets = r.packets.filter((n) => {
				let r = n.payload;
				return n.src !== t.targetIp || r.kind !== "udp" || r.data.kind !== "dhcp" || r.data.type !== "release" || (this.emitFrame(e, t.senderMac, n), !1);
			}), r.packets.length || this.pending.delete(n));
		}
		e.ip && t.senderIp === e.ip && t.senderMac !== e.mac && this.hooks.onConflict?.(e.ip, t.senderMac, e), t.senderIp !== "0.0.0.0" && (r || this.arp.has(t.senderIp)) && (this.arp.get(t.senderIp)?.static || this.arp.set(t.senderIp, {
			mac: t.senderMac,
			iface: e.name,
			time: this.now
		}), this.flushPending(e, t.senderIp)), t.op === "request" && r && t.senderIp !== t.targetIp ? e.output({
			uid: E(),
			src: n ?? e.mac,
			dst: t.senderMac,
			type: "arp",
			payload: {
				kind: "arp",
				op: "reply",
				senderMac: n ?? e.mac,
				senderIp: t.targetIp,
				targetMac: t.senderMac,
				targetIp: t.senderIp
			}
		}) : t.op === "request" && !r && e.ip && this.hooks.answersArp?.(e, t.targetIp) ? e.output({
			uid: E(),
			src: e.mac,
			dst: t.senderMac,
			type: "arp",
			payload: {
				kind: "arp",
				op: "reply",
				senderMac: e.mac,
				senderIp: t.targetIp,
				targetMac: t.senderMac,
				targetIp: t.senderIp
			}
		}) : t.op === "request" && !r && this.proxyArp(e, t);
	}
	proxyArpEnabled = !1;
	proxyArp(e, t) {
		if (!this.forwarding || !this.proxyArpEnabled || !e.ip || !e.mask || p(t.targetIp, e.ip, e.mask)) return !1;
		let n = this.lookup(t.targetIp);
		return !n || n.iface.name === e.name ? !1 : (e.output({
			uid: E(),
			src: e.mac,
			dst: t.senderMac,
			type: "arp",
			payload: {
				kind: "arp",
				op: "reply",
				senderMac: e.mac,
				senderIp: t.targetIp,
				targetMac: t.senderMac,
				targetIp: t.senderIp
			}
		}), !0);
	}
	flushPending(e, t) {
		let n = `${e.name}|${t}`, r = this.pending.get(n);
		if (!r) return;
		this.pending.delete(n);
		let i = this.arp.get(t).mac;
		for (let t of r.packets) this.emitFrame(e, i, t);
	}
	handleIp(e, t, n) {
		if (this.hooks.filter && !this.hooks.filter("in", e, t)) {
			this.owner.drop(n, `Denied by inbound access list on ${e.name}`);
			return;
		}
		let r = t;
		this.hooks.preRoute && (r = this.hooks.preRoute(e, r)), r.dst === "255.255.255.255" || e.ip && e.mask && r.dst === d(e.ip, e.mask) ? (this.deliverLocal(e, r), this.hooks.onBroadcast?.(e, r)) : g(r.dst) ? this.groups.has(r.dst) && this.deliverLocal(e, r) : this.isLocalIp(r.dst) || this.hooks.virtualAddress?.(e, r.dst) || !e.ip && r.protocol === "udp" && r.payload.dstPort === 68 ? this.deliverLocal(e, r) : this.forwarding ? this.forward(e, r, n) : this.owner.drop(n, "Not the destination and IP routing is disabled");
	}
	forward(e, t, n) {
		if (t.ttl <= 1) {
			this.owner.drop(n, "TTL expired in transit"), this.sendIcmpError(t, "time-exceeded", 0, e);
			return;
		}
		let r = this.lookup(t.dst);
		if (!r) {
			this.owner.drop(n, `No route to ${t.dst}`), this.sendIcmpError(t, "dest-unreachable", 0, e);
			return;
		}
		let i = {
			...t,
			ttl: t.ttl - 1
		};
		this.hooks.filter && !this.hooks.filter("out", r.iface, i) ? (this.owner.drop(n, `Denied by outbound access list on ${r.iface.name}`), this.sendIcmpError(t, "dest-unreachable", 13, e)) : this.hooks.postRoute && (i = this.hooks.postRoute(e, r.iface, i), !i) ? this.owner.drop(n, "NAT translation failed") : r.iface.ip && r.iface.mask && i.dst === d(r.iface.ip, r.iface.mask) ? this.owner.drop(n, "Directed broadcast not forwarded") : this.hooks.consumeForward?.(e, r.iface, i) || this.resolveAndSend(r.iface, r.nextHop, i);
	}
	sendIcmpError(e, t, n, r) {
		if (e.protocol === "icmp" && e.payload.type !== "echo-request" || e.src === "0.0.0.0" || t === "dest-unreachable" && this.now - this.lastUnreach < 1 && n !== 13) return;
		this.lastUnreach = this.now;
		let i = e.payload, a = {
			kind: "icmp",
			type: t,
			code: n,
			ident: i.kind === "icmp" ? i.ident : 0,
			seq: i.kind === "icmp" ? i.seq : 0,
			original: {
				src: e.src,
				dst: e.dst,
				protocol: e.protocol,
				ident: i.ident,
				seq: i.seq
			}
		};
		this.send({
			kind: "ipv4",
			id: A(),
			src: r?.ip ?? "",
			dst: e.src,
			ttl: 255,
			protocol: "icmp",
			payload: a
		});
	}
	deliverLocal(e, t) {
		let n = t.payload;
		if (n.kind === "icmp") return this.handleIcmp(e, t, n);
		if (n.kind === "udp") {
			let r = this.udp.get(n.dstPort);
			r && r(t, n, e);
		} else {
			if (n.kind === "tcp") return this.handleTcp(e, t, n);
			(n.kind === "ospf" || n.kind === "eigrp") && this.hooks.onProtocol?.(e, t);
		}
	}
	handleIcmp(e, t, n) {
		if (n.type === "echo-request") {
			let r = this.isLocalIp(t.dst) || this.hooks.virtualAddress?.(e, t.dst) ? t.dst : e.ip ?? "";
			this.send({
				kind: "ipv4",
				id: A(),
				src: r,
				dst: t.src,
				ttl: 255,
				protocol: "icmp",
				payload: {
					kind: "icmp",
					type: "echo-reply",
					code: 0,
					ident: n.ident,
					seq: n.seq,
					...n.echoData ? { echoData: n.echoData } : {},
					...n.size === void 0 ? {} : { size: n.size }
				}
			});
			return;
		}
		let r = `${n.ident}:${n.seq}`, i = this.echo.get(r);
		if (!i) return;
		this.echo.delete(r), i.timer?.cancel();
		let a = this.now - i.sent;
		n.type === "echo-reply" ? i.cb({
			kind: "reply",
			from: t.src,
			rtt: a,
			ttl: t.ttl
		}) : n.type === "time-exceeded" ? i.cb({
			kind: "ttl-exceeded",
			from: t.src,
			rtt: a
		}) : i.cb({
			kind: "unreachable",
			from: t.src,
			code: n.code,
			rtt: a
		});
	}
	echoIdent = Math.floor(Math.random() * 3e4) + 1;
	sendEcho(e, t, n) {
		let r = t.ident ?? this.echoIdent, i = t.seq ?? 0, a = `${r}:${i}`, o = {
			sent: this.now,
			cb: n
		};
		this.echo.set(a, o), o.timer = this.owner.schedule(t.timeout ?? 2e3, () => {
			this.echo.get(a) === o && (this.echo.delete(a), n({ kind: "timeout" }));
		}), this.send({
			kind: "ipv4",
			id: A(),
			src: t.src ?? "",
			dst: e,
			ttl: t.ttl ?? (this.forwarding ? 255 : 128),
			protocol: "icmp",
			payload: {
				kind: "icmp",
				type: "echo-request",
				code: 0,
				ident: r,
				seq: i,
				...t.size === void 0 ? {} : { size: t.size },
				...t.df ? { df: !0 } : {}
			}
		}) || (o.timer?.cancel(), this.echo.delete(a), this.owner.schedule(.01, () => n({
			kind: "unreachable",
			code: 0
		})));
	}
	newEchoIdent() {
		return this.echoIdent = this.echoIdent % 6e4 + 1, this.echoIdent;
	}
	sendUdp(e, t, n, r, i = {}) {
		return this.send({
			kind: "ipv4",
			id: A(),
			src: i.src ?? "",
			dst: e,
			ttl: i.ttl ?? 64,
			protocol: "udp",
			payload: {
				kind: "udp",
				srcPort: t,
				dstPort: n,
				data: r
			}
		}, { iface: i.iface });
	}
	ephemeralPort() {
		return this.nextPort = this.nextPort >= 65e3 ? 49152 : this.nextPort + 1, this.nextPort;
	}
	handleTcp(e, t, n) {
		let r = this.tcpClients.get(n.dstPort);
		if (r && r.dst === t.src && r.dstPort === n.srcPort) {
			if (n.flags.rst) {
				r.timer?.cancel(), this.tcpClients.delete(n.dstPort), r.cb({
					ok: !1,
					error: "Connection refused"
				});
				return;
			}
			if (r.state === "syn-sent" && n.flags.syn && n.flags.ack) {
				r.state = "established", this.tcpSend(t.dst, r.dst, r.srcPort, r.dstPort, { ack: !0 }, r.seq + 1, n.seq + 1), this.tcpSend(t.dst, r.dst, r.srcPort, r.dstPort, {
					ack: !0,
					psh: !0
				}, r.seq + 1, n.seq + 1, r.payload);
				return;
			}
			r.state === "established" && n.data !== void 0 && (r.timer?.cancel(), this.tcpClients.delete(n.dstPort), this.tcpSend(t.dst, r.dst, r.srcPort, r.dstPort, {
				ack: !0,
				fin: !0
			}, n.ack, n.seq + 1), r.cb({
				ok: !0,
				data: n.data
			}));
			return;
		}
		let i = this.tcp.get(n.dstPort);
		i ? n.flags.syn && !n.flags.ack ? this.tcpSend(t.dst, t.src, n.dstPort, n.srcPort, {
			syn: !0,
			ack: !0
		}, 1e3, n.seq + 1) : n.data !== void 0 && n.flags.psh && i(n.data, {
			src: t.src,
			srcPort: n.srcPort,
			dstIp: t.dst
		}, (e) => {
			e === null ? this.tcpSend(t.dst, t.src, n.dstPort, n.srcPort, { rst: !0 }, n.ack, n.seq + 1) : this.tcpSend(t.dst, t.src, n.dstPort, n.srcPort, {
				ack: !0,
				psh: !0,
				fin: !0
			}, n.ack, n.seq + n.data.length, e);
		}) : n.flags.rst || this.tcpSend(t.dst, t.src, n.dstPort, n.srcPort, {
			rst: !0,
			ack: !0
		}, 0, n.seq + 1);
	}
	tcpSend(e, t, n, r, i, a, o, s) {
		this.send({
			kind: "ipv4",
			id: A(),
			src: e,
			dst: t,
			ttl: 64,
			protocol: "tcp",
			payload: {
				kind: "tcp",
				srcPort: n,
				dstPort: r,
				seq: a,
				ack: o,
				flags: i,
				data: s
			}
		});
	}
	tcpRequest(e, t, n, r, i = 6e3) {
		let a = this.ephemeralPort(), o = {
			dst: e,
			dstPort: t,
			srcPort: a,
			state: "syn-sent",
			payload: n,
			cb: r,
			seq: Math.floor(Math.random() * 1e4)
		};
		this.tcpClients.set(a, o), o.timer = this.owner.schedule(i, () => {
			this.tcpClients.get(a) === o && (this.tcpClients.delete(a), r({
				ok: !1,
				error: "Connection timed out"
			}));
		});
		let s = () => this.send({
			kind: "ipv4",
			id: A(),
			src: "",
			dst: e,
			ttl: 64,
			protocol: "tcp",
			payload: {
				kind: "tcp",
				srcPort: a,
				dstPort: t,
				seq: o.seq,
				ack: 0,
				flags: { syn: !0 }
			}
		}), c = s(), l = 0, u = () => {
			this.tcpClients.get(a) !== o || o.state !== "syn-sent" || l >= 4 || (l++, s(), this.owner.schedule(1e3, u));
		};
		c && this.owner.schedule(1e3, u), c || (o.timer?.cancel(), this.tcpClients.delete(a), this.owner.schedule(.01, () => r({
			ok: !1,
			error: "No route to host"
		})));
	}
	sourceFor(e) {
		return this.lookup(e)?.iface.ip;
	}
	arpTable() {
		return [...this.arp.entries()].filter(([, e]) => e.static || this.now - e.time < ue).map(([e, t]) => ({
			ip: e,
			mac: t.mac,
			iface: t.iface,
			age: Math.floor((this.now - t.time) / 6e4),
			static: !!t.static
		})).sort((e, t) => i(e.ip) - i(t.ip));
	}
	clearArp() {
		for (let [e, t] of this.arp) t.static || this.arp.delete(e);
	}
};
function fe(e) {
	let t = e.split(".").map(Number);
	return [
		"01",
		"00",
		"5e",
		(t[1] & 127).toString(16).padStart(2, "0"),
		t[2].toString(16).padStart(2, "0"),
		t[3].toString(16).padStart(2, "0")
	].join(":");
}
// src/engine/services.ts
var pe = class {
	stack;
	pools = [];
	excluded = [];
	bindings = /* @__PURE__ */ new Map();
	offered = /* @__PURE__ */ new Map();
	enabled = !0;
	conflicts = [];
	constructor(e) {
		this.stack = e;
	}
	reset() {
		this.bindings.clear(), this.offered.clear();
	}
	expire() {
		let e = this.stack.now;
		for (let [t, n] of this.bindings) n.expires <= e && this.bindings.delete(t);
		for (let [t, n] of this.offered) n.time + 6e4 <= e && this.offered.delete(t);
	}
	isExcluded(e) {
		let t = i(e);
		return this.excluded.some((e) => t >= i(e.from) && t <= i(e.to));
	}
	inUse(e, t) {
		for (let n of this.bindings.values()) if (n.ip === e && n.mac !== t) return !0;
		for (let [n, r] of this.offered) if (r.ip === e && n !== t) return !0;
		return !1;
	}
	poolFor(e) {
		if (!r(e)) return;
		let t;
		for (let n of this.pools) r(n.network) && c(n.mask) && p(e, n.network, n.mask) && (!t || i(n.mask) > i(t.mask)) && (t = n);
		return t;
	}
	allocate(e, t, n) {
		let o = this.bindings.get(t), s = i(u(e.network, e.mask)), c = i(d(e.network, e.mask)), l = s + 1, f = c - 1;
		e.start && r(e.start) && (l = Math.max(l, i(e.start)), e.max !== void 0 && (f = Math.min(f, i(e.start) + e.max - 1)));
		let p = new Set(this.stack.interfaces().map((e) => e.ip)), m = (n) => !this.isExcluded(n) && !this.inUse(n, t) && !p.has(n) && n !== e.defaultRouter && n !== e.dns;
		for (let t of [o?.pool === e.name ? o.ip : void 0, n]) {
			if (!t || !r(t)) continue;
			let e = i(t);
			if (e >= l && e <= f && m(t)) return t;
		}
		for (let e = l; e <= f && e - l < 65536; e++) {
			let t = a(e);
			if (m(t)) return t;
		}
	}
	handle(e, t, r) {
		if (!this.enabled || (this.expire(), r.type !== "discover" && r.type !== "request" && r.type !== "release")) return !1;
		if (r.type === "release") {
			let e = this.bindings.get(r.clientMac);
			return e && t.src === e.ip && (!r.serverIp || this.stack.isLocalIp(r.serverIp)) && (this.bindings.delete(r.clientMac), this.offered.delete(r.clientMac)), !0;
		}
		let i = r.relayIp ?? r.clientIp ?? e.ip;
		if (!i) return !1;
		let a = this.poolFor(i);
		if (!a || (a.lease ?? 86400) <= 0) return !1;
		let o = this.stack.now, s = (t, i) => {
			let o = {
				kind: "dhcp",
				type: t,
				xid: r.xid,
				clientMac: r.clientMac,
				yourIp: i,
				serverIp: e.ip,
				mask: a.mask,
				router: a.defaultRouter,
				dns: a.dns,
				domain: a.domain,
				tftpServers: t === "ack" || t === "offer" ? a.tftpServers?.slice() : void 0,
				lease: a.lease ?? 86400,
				relayIp: r.relayIp
			};
			r.relayIp ? this.stack.sendUdp(r.relayIp, 67, 67, o, { src: e.ip }) : r.clientIp && t === "ack" ? this.stack.sendUdp(r.clientIp, 67, 68, o, { src: e.ip }) : this.stack.sendUdp(n, 67, 68, o, {
				src: e.ip,
				iface: e
			});
		};
		if (r.type === "discover") {
			let e = this.allocate(a, r.clientMac, r.requestedIp);
			return e && (this.offered.set(r.clientMac, {
				ip: e,
				pool: a,
				time: o,
				xid: r.xid
			}), s("offer", e)), !0;
		}
		let c = this.offered.get(r.clientMac);
		if (r.serverIp && !this.stack.isLocalIp(r.serverIp)) return c?.xid === r.xid && this.offered.delete(r.clientMac), !0;
		let l = r.requestedIp ?? r.clientIp, u = this.bindings.get(r.clientMac), d = c?.xid === r.xid && c.ip === l && c.pool === a, f = u?.xid === r.xid && u.ip === l && u.pool === a.name;
		if (r.serverIp && (!l || !d && !f)) return !0;
		let m = this.allocate(a, r.clientMac, l);
		return !m || l && m !== l || !p(m, a.network, a.mask) ? (s("nak"), !0) : (this.offered.delete(r.clientMac), this.bindings.set(r.clientMac, {
			ip: m,
			mac: r.clientMac,
			pool: a.name,
			xid: r.xid,
			expires: o + (a.lease ?? 86400) * 1e3
		}), s("ack", m), !0);
	}
};
function me(e, t, n, r) {
	let i = n.payload;
	if (i.kind !== "udp" || i.dstPort !== 67 || i.data.kind !== "dhcp" || !t.ip) return;
	let a = i.data;
	if (a.type !== "offer" && a.type !== "ack" && a.type !== "nak") for (let n of r) e.sendUdp(n, 67, 67, {
		...a,
		relayIp: t.ip
	}, { src: t.ip });
}
function he(e, t) {
	if (!t.relayIp || t.type !== "offer" && t.type !== "ack" && t.type !== "nak") return !1;
	let r = e.interfaces().find((e) => e.ip === t.relayIp);
	return r ? (e.sendUdp(n, 67, 68, { ...t }, {
		src: r.ip,
		iface: r
	}), !0) : !1;
}
var ge = class {
	stack;
	iface;
	mac;
	state = "idle";
	xid = 0;
	lease;
	exchange = [];
	attempts = 0;
	offer;
	renewal;
	requestTime = 0;
	onBound;
	onExpired;
	onFail;
	constructor(e, t, n) {
		this.stack = e, this.iface = t, this.mac = n;
	}
	start() {
		this.renewal = void 0, this.state = "selecting", this.attempts = 0, this.lease = void 0, this.discover();
	}
	stop() {
		this.renewal = void 0, this.state = "idle", this.xid = 0, this.lease = void 0, this.offer = void 0, this.exchange = [];
	}
	release() {
		this.lease?.server && this.stack.sendUdp(this.lease.server, 68, 67, {
			kind: "dhcp",
			type: "release",
			xid: this.xid,
			clientMac: this.mac(),
			serverIp: this.lease.server
		}), this.stop();
	}
	discover() {
		if (this.state !== "selecting") return;
		this.attempts++, this.offer = void 0, this.exchange = ["discover"], this.xid = Math.floor(Math.random() * 0x7fffffff);
		let e = this.xid;
		this.stack.sendUdp(n, 68, 67, {
			kind: "dhcp",
			type: "discover",
			xid: e,
			clientMac: this.mac()
		}, {
			src: "0.0.0.0",
			iface: this.iface()
		}), this.stack.owner.schedule(this.attempts < 4 ? 2500 : 5e3, () => {
			this.xid === e && this.state !== "bound" && this.state !== "idle" && (this.attempts >= 4 ? (this.state = "failed", this.onFail?.(), this.stack.owner.schedule(15e3, () => {
				this.xid === e && this.state === "failed" && (this.state = "selecting", this.attempts = 0, this.discover());
			})) : (this.state = "selecting", this.discover()));
		});
	}
	maintain(e, t) {
		if (t === 0x7fffffff || !e.server) return;
		let r = this.requestTime + t * 875, i = this.requestTime + t * 1e3, a = () => {
			if (this.lease !== e || this.state !== "bound") return;
			let t = this.stack.now;
			if (t >= i) {
				this.onExpired?.(), this.start();
				return;
			}
			let o = t >= r;
			this.renewal = o ? "rebind" : "renew", this.requestTime = t, this.xid = Math.floor(Math.random() * 0x7fffffff), this.exchange = ["request"], this.stack.sendUdp(o ? n : e.server, 68, 67, {
				kind: "dhcp",
				type: "request",
				xid: this.xid,
				clientMac: this.mac(),
				clientIp: e.ip
			}, {
				src: e.ip,
				iface: o ? this.iface() : void 0
			});
			let s = (o ? i : r) - t;
			this.stack.owner.schedule(Math.min(s, Math.max(6e4, s / 2)), a);
		};
		this.stack.owner.schedule(Math.max(0, this.requestTime + t * 500 - this.stack.now), a);
	}
	handle(e) {
		if (e.xid !== this.xid || e.clientMac !== this.mac()) return;
		if (e.type === "offer" && this.state === "selecting") {
			if (!r(e.serverIp) || !r(e.yourIp) || e.yourIp === "0.0.0.0") return;
			this.exchange.push("offer", "request"), this.offer = e, this.state = "requesting", this.requestTime = this.stack.now, this.stack.sendUdp(n, 68, 67, {
				kind: "dhcp",
				type: "request",
				xid: this.xid,
				clientMac: this.mac(),
				requestedIp: e.yourIp,
				serverIp: e.serverIp,
				relayIp: void 0
			}, {
				src: "0.0.0.0",
				iface: this.iface()
			});
			return;
		}
		let t = this.state === "requesting" && e.serverIp === this.offer?.serverIp, i = this.renewal && (this.renewal === "rebind" || e.serverIp === this.lease?.server);
		if ((t || i) && r(e.serverIp)) {
			if (e.type === "ack") {
				let n = t ? this.offer?.yourIp : this.lease?.ip;
				if (!e.yourIp || e.yourIp !== n || !e.mask || !c(e.mask) || (e.lease ?? 86400) <= 0) return;
				this.exchange.push("ack"), this.renewal = void 0, this.state = "bound", this.lease = {
					ip: e.yourIp,
					mask: e.mask,
					router: e.router,
					dns: e.dns,
					domain: e.domain,
					tftpServers: e.tftpServers?.slice(),
					server: e.serverIp,
					relay: e.relayIp
				}, this.onBound?.(this.lease), this.maintain(this.lease, e.lease ?? 86400);
			} else e.type === "nak" && (this.exchange.push("nak"), i && this.onExpired?.(), this.lease = void 0, this.renewal = void 0, this.state = "selecting", this.stack.owner.schedule(1e3, () => this.discover()));
		}
	}
};
function _e(e, t) {
	let n = [], r = t.toLowerCase().replace(/\.$/, "");
	for (let t = 0; t < 8; t++) {
		let t = e.find((e) => e.name.toLowerCase().replace(/\.$/, "") === r);
		if (!t || (n.push({
			name: r,
			type: t.type,
			value: t.value
		}), t.type === "A")) break;
		r = t.value.toLowerCase();
	}
	return n;
}
function ve(e, t) {
	e.udp.set(53, (n, r) => {
		let i = r.data;
		if (i.kind !== "dns" || i.response) return;
		let a = _e(t(), i.name), o = {
			...i,
			response: !0,
			answers: a,
			rcode: a.some((e) => e.type === "A") ? "ok" : "nxdomain"
		};
		e.sendUdp(n.src, 53, r.srcPort, o, { src: n.dst });
	});
}
var ye = class {
	stack;
	cache = /* @__PURE__ */ new Map();
	waiting = /* @__PURE__ */ new Map();
	port = 0;
	constructor(e) {
		this.stack = e;
	}
	attach() {
		this.port = this.stack.ephemeralPort(), this.stack.udp.set(this.port, (e, t) => {
			let n = t.data;
			if (n.kind !== "dns" || !n.response) return;
			let r = this.waiting.get(n.id);
			if (!r) return;
			this.waiting.delete(n.id);
			let i = n.answers.find((e) => e.type === "A");
			i && this.cache.set(n.name.toLowerCase(), {
				ip: i.value,
				time: this.stack.now
			}), r(i ? i.value : null, i ? void 0 : "Non-existent domain");
		});
	}
	resolve(e, t, n) {
		if (r(e)) return n(e);
		let i = this.cache.get(e.toLowerCase());
		if (i) return n(i.ip);
		if (!t) return n(null, "No DNS server configured");
		this.port || this.attach();
		let a = Math.floor(Math.random() * 65535);
		this.waiting.set(a, n), this.stack.sendUdp(t, this.port, 53, {
			kind: "dns",
			id: a,
			response: !1,
			name: e,
			qtype: "A",
			answers: [],
			rcode: "ok"
		}), this.stack.owner.schedule(3e3, () => {
			this.waiting.has(a) && (this.waiting.delete(a), n(null, "DNS request timed out"));
		});
	}
};
function be(e) {
	let [t, ...n] = e.split("\r\n"), [r, i] = t.split(" "), a = n.find((e) => e.toLowerCase().startsWith("host:"))?.slice(5).trim() ?? "";
	return {
		method: r ?? "GET",
		path: i ?? "/",
		host: a
	};
}
function xe(e, t, n = "text/html") {
	return `HTTP/1.1 ${e} ${e === 200 ? "OK" : e === 404 ? "Not Found" : e === 403 ? "Forbidden" : "Error"}\r\nServer: OpenPacketLab\r\nContent-Type: ${n}\r\nContent-Length: ${t.length}\r\n\r\n${t}`;
}
// src/engine/devices/host.ts
function Se() {
	return {
		speed: "auto",
		duplex: "auto",
		mtu: 1500
	};
}
var Ce = "<html>\n<head><title>OpenPacketLab</title></head>\n<body>\n<h1>It works!</h1>\n<p>This page is served by a simulated web server in OpenPacketLab.</p>\n<p>Edit it in the server's Services tab.</p>\n</body>\n</html>";
function we() {
	return {
		http: {
			enabled: !0,
			https: !0,
			files: { "index.html": Ce }
		},
		dns: {
			enabled: !1,
			records: []
		},
		dhcp: {
			enabled: !1,
			pools: [{
				name: "serverPool",
				defaultRouter: "0.0.0.0",
				dns: "0.0.0.0",
				start: "192.168.1.100",
				mask: "255.255.255.0",
				max: 50
			}]
		},
		syslog: {
			enabled: !1,
			entries: []
		}
	};
}
var Te = {
	pc: { model: "Desktop PC" },
	laptop: { model: "Laptop" },
	server: { model: "Rack Server" },
	printer: { model: "Network Printer" },
	tablet: {
		model: "Tablet",
		wireless: !0
	},
	phone: {
		model: "Smartphone",
		wireless: !0
	},
	iot: { model: "IoT Sensor" }
}, F = class extends ce {
	kind;
	model;
	isHost = !0;
	nic;
	ipConfig = {
		mode: "static",
		ip: "",
		mask: "",
		gateway: "",
		dns: ""
	};
	active = {
		ip: "",
		mask: "",
		gateway: "",
		dns: ""
	};
	stack;
	dhcp;
	resolver;
	services;
	dhcpServer;
	iface;
	dhcpStatus = "";
	nicConfig = Se();
	ipConflict;
	promptHistory = [];
	constructor(e, t, n) {
		super(e, n), this.kind = t, this.model = Te[t]?.model ?? "Host", this.nic = new N(this, "FastEthernet0", "Fa0", "copper", 100, S()), this.ports = [this.nic];
		let r = this;
		this.iface = {
			name: "FastEthernet0",
			get ip() {
				return r.active.ip || void 0;
			},
			get mask() {
				return r.active.mask || void 0;
			},
			get mac() {
				return r.nic.mac;
			},
			isUp: () => this.nic.isUp,
			output: (e) => this.send(this.nic, e)
		}, this.stack = new de(this, !1, () => [this.iface]), this.dhcp = new ge(this.stack, () => this.iface, () => this.nic.mac), this.dhcp.onBound = (e) => {
			let t = this.active.ip !== e.ip || this.active.gateway !== (e.router ?? "") || this.active.mask !== e.mask;
			this.active = {
				ip: e.ip,
				mask: e.mask,
				gateway: e.router ?? "",
				dns: e.dns ?? ""
			}, t && this.applyActive(), this.dhcpStatus = "DHCP request successful.";
		}, this.dhcp.onExpired = () => {
			this.active = {
				ip: "",
				mask: "",
				gateway: "",
				dns: ""
			}, this.applyActive(), this.dhcpStatus = "Lease expired. Requesting IP address...";
		}, this.dhcp.onFail = () => {
			let e = Math.floor(Math.random() * 65e3) + 256;
			this.active = {
				ip: `169.254.${e >> 8 & 255}.${e & 255}`,
				mask: "255.255.0.0",
				gateway: "",
				dns: ""
			}, this.applyActive(), this.dhcpStatus = "DHCP failed. APIPA is being used.";
		}, this.stack.hooks.onConflict = (e, t) => {
			this.ipConflict?.ip !== e && (this.ipConflict = {
				ip: e,
				mac: t,
				time: this.net?.time ?? 0
			}, this.log(`Windows has detected an IP address conflict: another device on this network (${t}) is using ${e}.`));
		}, this.resolver = new ye(this.stack), this.stack.udp.set(68, (e, t) => {
			t.data.kind === "dhcp" && this.dhcp.handle(t.data);
		}), t === "server" && this.enableServices(we());
	}
	enableServices(e) {
		this.services = e, this.dhcpServer = new pe(this.stack), this.syncServices(), ve(this.stack, () => this.services?.dns.enabled ? this.services.dns.records : []), this.stack.udp.set(67, (e, t) => {
			this.services?.dhcp.enabled && t.data.kind === "dhcp" && this.dhcpServer.handle(this.iface, e, t.data);
		}), this.stack.udp.set(514, (e, t) => {
			this.services?.syslog.enabled && t.data.kind === "syslog" && (this.services.syslog.entries.push({
				time: this.net?.time ?? 0,
				from: e.src,
				text: t.data.text
			}), this.services.syslog.entries.length > 1e3 && this.services.syslog.entries.shift());
		});
		let t = (e) => (t, n, r) => {
			let i = this.services?.http;
			if (!i?.enabled || e && !i.https) return r(null);
			let a = be(t).path.replace(/^\/+/, "") || "index.html";
			!(a in i.files) && a + ".html" in i.files && (a += ".html");
			let o = i.files[a];
			r(o === void 0 ? xe(404, "<html><body><h1>404 Not Found</h1></body></html>") : xe(200, o));
		};
		this.stack.tcp.set(80, t(!1)), this.stack.tcp.set(443, t(!0));
	}
	syncServices() {
		this.services && this.dhcpServer && (this.dhcpServer.enabled = this.services.dhcp.enabled, this.dhcpServer.pools = this.services.dhcp.pools.filter((e) => r(e.start) && c(e.mask)).map((e) => ({
			name: e.name,
			network: e.start,
			mask: e.mask,
			start: e.start,
			max: e.max,
			defaultRouter: r(e.defaultRouter) && e.defaultRouter !== "0.0.0.0" ? e.defaultRouter : void 0,
			dns: r(e.dns) && e.dns !== "0.0.0.0" ? e.dns : void 0
		})));
	}
	get label() {
		return this.hostname;
	}
	receive(e, t) {
		e === this.nic && this.stack.receive(this.iface, t);
	}
	start() {
		this.applyConfig();
	}
	stop() {
		this.stack.reset(), this.dhcp.stop();
	}
	lastUp = !1;
	onLinkChange(e) {
		let t = this.nic.isUp;
		t && !this.lastUp && this.ipConfig.mode === "dhcp" && this.dhcp.state !== "bound" && this.dhcp.start(), t && !this.lastUp && this.active.ip && (this.schedule(10, () => this.stack.gratuitousArp(this.iface)), this.schedule(31e3, () => this.stack.gratuitousArp(this.iface))), this.lastUp = t;
	}
	applyNic() {
		this.nic.speedSetting = this.nicConfig.speed, this.nic.duplexSetting = this.nicConfig.duplex, this.nic.mtu = this.nicConfig.mtu, this.nic.link && this.net?.linkChanged(this.nic.link);
	}
	applyActive() {
		this.ipConflict = void 0, this.stack.defaultGateway = r(this.active.gateway) ? this.active.gateway : void 0, this.stack.clearArp();
	}
	applyConfig() {
		let e = this.ipConfig;
		e.mode === "dhcp" ? (this.active = {
			ip: "",
			mask: "",
			gateway: "",
			dns: ""
		}, this.applyActive(), this.dhcpStatus = "Requesting IP address...", this.nic.isUp && this.powered && this.net && this.dhcp.start()) : (this.dhcp.stop(), this.dhcpStatus = "", this.active = {
			ip: r(e.ip) ? e.ip : "",
			mask: c(e.mask) ? e.mask : "",
			gateway: r(e.gateway) ? e.gateway : "",
			dns: r(e.dns) ? e.dns : ""
		}, this.applyActive()), this.lastUp = this.nic.isUp;
	}
	renew() {
		this.ipConfig.mode === "dhcp" && (this.dhcpStatus = "Requesting IP address...", this.dhcp.start());
	}
	release() {
		this.dhcp.release(), this.active = {
			ip: "",
			mask: "",
			gateway: "",
			dns: ""
		}, this.applyActive();
	}
	serialize() {
		return {
			hostname: this.hostname,
			mac: this.nic.mac,
			...this.nic.media === "wireless" ? { wireless: !0 } : {},
			ip: { ...this.ipConfig },
			services: this.services ? JSON.parse(JSON.stringify({
				...this.services,
				syslog: {
					...this.services.syslog,
					entries: []
				}
			})) : void 0,
			portUp: this.nic.adminUp,
			...this.nicConfig.speed !== "auto" || this.nicConfig.duplex !== "auto" || this.nicConfig.mtu !== 1500 ? { nic: { ...this.nicConfig } } : {}
		};
	}
	load(e) {
		if (typeof e.hostname == "string" && (this.hostname = e.hostname), typeof e.mac == "string" && (this.nic.mac = e.mac), this.nic.media = e.wireless === !0 ? "wireless" : "copper", e.ip && (this.ipConfig = {
			...this.ipConfig,
			...e.ip
		}), e.services) {
			let t = we(), n = e.services;
			this.enableServices({
				...t,
				...n,
				syslog: {
					...t.syslog,
					...n.syslog ?? {}
				}
			});
		}
		typeof e.portUp == "boolean" && (this.nic.adminUp = e.portUp), e.nic && (this.nicConfig = {
			...Se(),
			...e.nic
		}, this.applyNic()), this.net && this.applyConfig();
	}
}, Ee = (e) => e.tracks ?? (e.track ? [e.track] : []);
function De(e, t, n) {
	let r = Ee(e).filter((e) => e.iface !== t);
	n !== void 0 && r.push({
		iface: t,
		decrement: n
	}), delete e.track, e.tracks = r;
}
var Oe = (e) => e === 2 ? "224.0.0.102" : "224.0.0.2";
function ke(e, t) {
	let n = t.toString(16);
	return (e === 2 ? "00000c9ff" + n.padStart(3, "0") : "00000c07ac" + n.padStart(2, "0")).match(/../g).join(":");
}
var Ae = (e, t) => t.priority - e.priority || i(t.ip) - i(e.ip), je = class {
	stack;
	config;
	states = /* @__PURE__ */ new Map();
	constructor(e, t) {
		this.stack = e, this.config = t;
		for (let t of [1, 2]) e.groups.add(Oe(t));
		e.hooks.virtualAddress = (e, t) => this.activeMac(e, t), e.hooks.virtualFrame = (e, t) => this.accepts(e, t), e.udp.set(1985, (e, t, n) => {
			if (t.srcPort !== 1985 || t.data.kind !== "raw" || t.data.text.length > 300) return;
			let [i, a, o, s, c, l, u, d, f] = t.data.text.split(" ");
			if (i !== "HSRP" || a !== "1" && a !== "2" || !/^\d{1,4}$/.test(o) || !r(s) || e.dst !== Oe(+a) || !n.mask || !n.ip || !p(e.src, n.ip, n.mask) || ![
				"Active",
				"Standby",
				"Listen"
			].includes(l) || !Number.isInteger(+u) || +u < 1 || +u > 255 || !Number.isInteger(+c) || +c < 0 || +c > 255) return;
			let m = this.now + 1e3 * u;
			for (let t of this.states.values()) {
				if (t.name !== n.name || t.group !== +o && t.vip !== s || e.src === t.ip && (!f || f === n.mac)) continue;
				let r = t.group === +o ? t.version === +a ? t.vip === s ? e.src === t.ip ? "duplicate-interface-address" : "" : "vip-mismatch" : "version-mismatch" : "group-mismatch";
				if (r) {
					t.mismatches++, t.warnings.set(r, m);
					continue;
				}
				let i = this.config()[t.name]?.groups[t.group];
				i && (+u !== (i.hold ?? 10) || d && +d !== (i.hello ?? 3)) && t.warnings.set("timer-mismatch", m), t.received++, t.peers.set(e.src, {
					ip: e.src,
					priority: +c,
					role: l,
					expires: m
				});
			}
		});
	}
	get now() {
		return this.stack.owner.net?.time ?? 0;
	}
	generation = 0;
	start() {
		let e = ++this.generation, t = () => {
			e === this.generation && this.stack.owner.powered && this.stack.owner.net && (this.tick(), this.stack.owner.schedule(1e3, t));
		};
		this.stack.owner.schedule(1e3, t);
	}
	stop() {
		this.generation++, this.states.clear();
	}
	tracked(e) {
		return this.stack.ifByName(e)?.isUp() ?? this.stack.owner.port(e)?.isUp;
	}
	validAddress(e, t, n) {
		return r(e) && p(e, t, n) && e !== u(t, n) && e !== d(t, n);
	}
	diagnostics() {
		let e = [];
		for (let [t, n] of Object.entries(this.config())) {
			let r = this.stack.ifByName(t);
			for (let [i, a] of Object.entries(n.groups)) {
				let o = this.states.get(t + "/" + i), s = a.unsupported ? "unsupported-option" : a.ip ? +i > (n.version === 1 ? 255 : 4095) ? "version-group" : !r?.ip || !r.mask ? "no-interface-address" : r.ip === a.ip ? "vip-equals-local" : this.validAddress(a.ip, r.ip, r.mask) ? Ee(a).some((e) => this.tracked(e.iface) === void 0) ? "unresolved-track" : r.isUp() ? !o || ![...o.peers.values()].some((e) => e.expires > this.now) ? "no-live-peer" : "" : "interface-down" : "invalid-vip-subnet" : "missing-vip";
				if (s && e.push({
					name: t,
					group: +i,
					issue: s
				}), o) for (let [n, r] of o.warnings) r > this.now && e.push({
					name: t,
					group: +i,
					issue: n
				});
			}
		}
		return e;
	}
	rows() {
		return [...this.states.values()].map(({ peers: e, warnings: t, ready: n, next: r, ...i }) => {
			let a = this.config()[i.name]?.groups[i.group];
			return {
				...i,
				configuredPriority: a?.priority ?? 100,
				tracking: a ? Ee(a).map((e) => ({
					...e,
					up: this.tracked(e.iface)
				})) : [],
				peers: [...e.values()].filter((e) => e.expires > this.now).length
			};
		});
	}
	activeMac(e, t) {
		for (let n of this.states.values()) if (n.role === "Active" && n.name === e.name && n.vip === t && e.isUp()) return ke(n.version, n.group);
	}
	accepts(e, t) {
		if (!t.startsWith("00:00:0c:")) return !1;
		for (let n of this.states.values()) if (n.name === e.name && n.role === "Active" && t === ke(n.version, n.group) && e.isUp()) return !0;
		return !1;
	}
	tick() {
		let t = /* @__PURE__ */ new Set(), n = this.now;
		for (let [r, i] of Object.entries(this.config())) {
			let a = this.stack.ifByName(r);
			if (a?.ip && a.mask && a.isUp()) for (let [o, s] of Object.entries(i.groups)) {
				if (!s.ip || s.ip === a.ip || !this.validAddress(s.ip, a.ip, a.mask) || s.unsupported || Ee(s).some((e) => this.tracked(e.iface) === void 0) || +o > (i.version === 1 ? 255 : 4095)) continue;
				let c = r + "/" + o;
				t.add(c);
				let l = s.hello ?? 3, u = s.hold ?? 10, d = this.states.get(c);
				d && d.vip === s.ip && d.version === i.version && d.ip === a.ip || (d = {
					name: r,
					group: +o,
					version: i.version,
					ip: a.ip,
					vip: s.ip,
					role: "Listen",
					preempt: !1,
					priority: 100,
					peers: /* @__PURE__ */ new Map(),
					warnings: /* @__PURE__ */ new Map(),
					ready: n + u * 1e3,
					next: n,
					received: 0,
					mismatches: 0
				}, this.states.set(c, d));
				let f = d.role, p = d.priority, m = Ee(s).reduce((e, t) => e + (this.tracked(t.iface) === !1 ? t.decrement : 0), 0);
				d.priority = Math.max(0, (s.priority ?? 100) - m), d.preempt = !!s.preempt;
				for (let [e, t] of d.peers) t.expires <= n && d.peers.delete(e);
				let h = {
					ip: d.ip,
					role: f,
					priority: d.priority,
					expires: 1e400
				}, g = [h, ...d.peers.values()].sort(Ae), _ = g.find((e) => e.role === "Active"), v = _ ?? (n >= d.ready ? g[0] : void 0);
				_ && d.preempt && h.priority > _.priority && g[0] === h && (v = h);
				let y = v && g.find((e) => e !== v);
				if (d.active = v?.ip, d.standby = y?.ip, d.role = v === h ? "Active" : y === h ? "Standby" : "Listen", f !== d.role && d.role === "Active") {
					let t = ke(i.version, +o);
					a.output({
						uid: E(),
						src: t,
						dst: e,
						type: "arp",
						payload: {
							kind: "arp",
							op: "request",
							senderMac: t,
							senderIp: s.ip,
							targetMac: "00:00:00:00:00:00",
							targetIp: s.ip
						}
					});
				}
				(d.next <= n || f !== d.role || p !== d.priority) && (d.next = n + l * 1e3, this.stack.sendUdp(Oe(i.version), 1985, 1985, {
					kind: "raw",
					text: [
						"HSRP",
						i.version,
						o,
						s.ip,
						d.priority,
						d.role,
						u,
						l,
						a.mac
					].join(" ")
				}, {
					iface: a,
					src: a.ip,
					ttl: 1
				}));
			}
		}
		for (let e of this.states.keys()) t.has(e) || this.states.delete(e);
	}
};
function Me(e, t) {
	let n = e?.[t];
	if (!n) return [];
	let r = n.version === 2 ? [" standby version 2"] : [];
	for (let [e, t] of Object.entries(n.groups)) {
		let n = " standby " + e + " ";
		t.ip && r.push(n + "ip " + t.ip), t.priority !== void 0 && r.push(n + "priority " + t.priority), t.preempt && r.push(n + "preempt"), t.hello && r.push(n + "timers " + t.hello + " " + t.hold);
		for (let e of Ee(t)) r.push(n + "track " + e.iface + " " + e.decrement);
		t.unsupported && r.push(" ! Unsupported standby option; group disabled in simulation");
	}
	return r;
}
// src/engine/devices/ios.ts
var Ne = "01:80:c2:00:00:0e", Pe = "01:80:c2:00:00:00";
function Fe() {
	return {
		consoleLogin: !1,
		vtyLogin: "none",
		vtyTransport: "all",
		users: [],
		passwordEncryption: !1,
		sshKeyBits: 0,
		domainLookup: !0,
		lldp: !0,
		cdp: !0,
		logging: { synchronous: !1 },
		execTimeout: 10,
		clockOffsetMs: 0,
		extra: []
	};
}
var Ie = class extends ce {
	importedPorts = /* @__PURE__ */ new Map();
	loadPortNames(e) {
		if (this.importedPorts.clear(), !e || typeof e != "object") return;
		let t = /* @__PURE__ */ new Set();
		for (let [n, r] of Object.entries(e)) typeof r == "string" && /^(?:(?:Fast|Gigabit|TenGigabit)?Ethernet|Serial)\d{1,3}(?:\/\d{1,3}){0,2}$/.test(r) && !this.port(r) && this.port(n)?.name === n && n.startsWith("Serial") === r.startsWith("Serial") && (t.has(r) ? this.importedPorts.delete(r) : this.importedPorts.set(r, n), t.add(r));
	}
	ios = Fe();
	startup;
	neighbors = /* @__PURE__ */ new Map();
	bootTime = 0;
	lastLinkState = /* @__PURE__ */ new Map();
	start() {
		this.bootTime = this.net?.time ?? 0, this.every(3e4, () => this.sendLldp(), 500);
	}
	stop() {
		this.neighbors.clear();
	}
	mgmtIp() {}
	trunkNative(e) {}
	sendLldp() {
		if (!this.ios.lldp && !this.ios.cdp) return;
		for (let e of this.ports) {
			if (!e.isUp || e.media === "console") continue;
			let t = {
				kind: "lldp",
				systemName: this.hostname,
				portId: e.name,
				model: this.model,
				capabilities: this.capabilities,
				mgmtIp: this.mgmtIp(),
				duplex: e.media === "copper" ? e.oper.duplex : void 0,
				nativeVlan: this.trunkNative(e)
			};
			this.send(e, {
				uid: E(),
				src: e.mac,
				dst: Ne,
				type: "lldp",
				payload: t
			});
		}
		let e = this.net?.time ?? 0;
		for (let [t, n] of this.neighbors) e - n.time > 12e4 && this.neighbors.delete(t);
	}
	handleLldp(e, t) {
		if (t.type !== "lldp" || t.payload.kind !== "lldp") return !1;
		let n = t.payload;
		if (this.neighbors.set(e.name, {
			device: n.systemName,
			localPort: e.name,
			remotePort: n.portId,
			model: n.model,
			capabilities: n.capabilities,
			ip: n.mgmtIp,
			time: this.net?.time ?? 0
		}), this.ios.cdp) {
			n.duplex && e.media === "copper" && n.duplex !== e.oper.duplex && this.log(`%CDP-4-DUPLEX_MISMATCH: duplex mismatch discovered on ${e.name} (not ${n.duplex === "full" ? "full" : "half"} duplex), with ${n.systemName} ${n.portId} (${n.duplex} duplex).`);
			let t = this.trunkNative(e);
			n.nativeVlan !== void 0 && t !== void 0 && n.nativeVlan !== t && this.log(`%CDP-4-NATIVE_VLAN_MISMATCH: Native VLAN mismatch discovered on ${e.name} (${t}), with ${n.systemName} ${n.portId} (${n.nativeVlan}).`);
		}
		return !0;
	}
	onLinkChange(e) {
		let t = e.isUp, n = this.lastLinkState.get(e.name);
		n !== t && (this.lastLinkState.set(e.name, t), (n !== void 0 || t) && (this.log(`%LINK-5-CHANGED: Interface ${e.name}, changed state to ${t ? "up" : e.adminUp ? "down" : "administratively down"}`), this.schedule(t ? 1e3 : 1, () => {
			this.log(`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${e.name}, changed state to ${t ? "up" : "down"}`);
		}), t ? this.schedule(1500, () => this.sendLldp()) : this.neighbors.delete(e.name)));
	}
	serialize() {
		return {
			running: this.serializeRunning(),
			startup: this.startup ? structuredClone(this.startup) : void 0,
			...this.importedPorts.size ? { physicalPorts: Object.fromEntries([...this.importedPorts].map(([e, t]) => [t, e])) } : {}
		};
	}
	load(e) {
		e.running && this.loadRunning(e.running), this.loadPortNames(e.physicalPorts), this.startup = e.startup ? structuredClone(e.startup) : void 0;
	}
	saveStartup() {
		this.startup = structuredClone(this.serializeRunning());
	}
	eraseStartup() {
		this.startup = void 0;
	}
	reload() {
		this.stop(), this.net?.clearOwner(this.id), this.factoryReset(), this.startup && this.loadRunning(structuredClone(this.startup)), this.lastLinkState.clear(), this.start();
		for (let e of this.ports) e.link && this.net?.linkChanged(e.link);
	}
	get mgmtStack() {
		return this.stack;
	}
	log(e) {
		super.log(e), e.startsWith("%") && this.syslog(e);
	}
	syslog(e) {
		let t = this.ios.logging.host;
		if (!t || !this.net || !this.powered) return;
		let n = Number(/^%[A-Z0-9_]+-(\d)-/.exec(e)?.[1] ?? 6);
		this.schedule(5, () => this.mgmtStack?.sendUdp(t, 514, 514, {
			kind: "syslog",
			severity: n,
			text: `${this.hostname}: ${e}`
		}));
	}
};
function Le(e) {
	return e === "ff:ff:ff:ff:ff:ff" || (parseInt(e.slice(0, 2), 16) & 1) == 1;
}
// src/engine/devices/routing.ts
function Re() {
	return {};
}
function ze() {
	return {
		version: 1,
		networks: [],
		passive: [],
		autoSummary: !0,
		defaultOriginate: !1,
		redistributeStatic: !1,
		redistributeConnected: !1
	};
}
function Be(e) {
	return {
		pid: e,
		networks: [],
		passive: [],
		defaultOriginate: !1,
		refBandwidth: 100
	};
}
function Ve(e) {
	return {
		asn: e,
		networks: [],
		passive: [],
		autoSummary: !1,
		redistributeStatic: !1
	};
}
function He(e, t) {
	return i(e.nextHop) - i(t.nextHop) || e.iface.localeCompare(t.iface);
}
var Ue = "224.0.0.9", We = "224.0.0.5", Ge = "224.0.0.10";
function Ke(e) {
	return {
		bw: e > 0 ? e * 1e3 : 1544,
		delay: e >= 1e3 ? 1 : e >= 100 ? 10 : e >= 10 ? 100 : 2e3
	};
}
var qe = class {
	dev;
	stack;
	cfg;
	ospfCandidates = [];
	ripTrigger;
	ripCandidates = /* @__PURE__ */ new Map();
	ripAdvertised = /* @__PURE__ */ new Map();
	ospfNeighbors = /* @__PURE__ */ new Map();
	ospfSettings = () => void 0;
	rejectedHellos = /* @__PURE__ */ new Map();
	helloDue = /* @__PURE__ */ new Map();
	helloTimer;
	lsdb = /* @__PURE__ */ new Map();
	ospfIfSig = "";
	ospfSeq = 1;
	spfPending;
	eigrpNeighbors = /* @__PURE__ */ new Map();
	running = !1;
	speedOf = () => 100;
	constructor(e, t, n) {
		this.dev = e, this.stack = t, this.cfg = n, t.udp.set(520, (e, t, n) => {
			t.data.kind === "rip" && this.onRip(n, e, t.data);
		}), t.hooks.onProtocol = (e, t) => this.onOspfOrEigrp(e, t);
	}
	get now() {
		return this.dev.net?.time ?? 0;
	}
	start() {
		this.running || (this.running = !0, this.dev.every(3e4, () => this.ripPeriodic(), 2e3), this.dev.every(1e3, () => this.ripAge()), this.dev.every(5e3, () => this.eigrpHello(), 200), this.apply());
	}
	stop() {
		this.running = !1, this.spfPending?.cancel(), this.spfPending = void 0, this.ripCandidates.clear(), this.ripAdvertised.clear(), this.ripTrigger?.cancel(), this.ripTrigger = void 0, this.ospfIfSig = "", this.helloTimer?.cancel(), this.helloDue.clear(), this.rejectedHellos.clear(), this.ospfCandidates = [], this.stack.dynamic.set("rip", []), this.stack.dynamic.set("ospf", []), this.stack.dynamic.set("eigrp", []), this.ospfNeighbors.clear(), this.lsdb.clear(), this.eigrpNeighbors.clear();
	}
	apply() {
		let e = this.cfg();
		e.rip ? (this.stack.groups.add(Ue), this.selectRip()) : (this.ripCandidates.clear(), this.ripAdvertised.clear(), this.stack.groups.delete(Ue), this.stack.dynamic.set("rip", [])), e.ospf && this.stack.forwarding ? this.stack.groups.add(We) : (this.helloTimer?.cancel(), this.helloDue.clear(), this.rejectedHellos.clear(), this.stack.groups.delete(We), this.ospfCandidates = [], this.stack.dynamic.set("ospf", []), this.ospfNeighbors.clear(), this.lsdb.clear()), e.eigrp ? this.stack.groups.add(Ge) : (this.stack.groups.delete(Ge), this.stack.dynamic.set("eigrp", []), this.eigrpNeighbors.clear()), this.running && this.dev.net && (e.rip && this.triggerRip(), e.ospf && this.stack.forwarding && (this.scheduleHello(50, !0), this.originateLsa()), e.eigrp && this.dev.schedule(50, () => this.eigrpHello()));
	}
	linkChanged() {
		if (!this.running) return;
		let e = this.cfg();
		if (e.rip && (this.selectRip(), this.triggerRip()), e.ospf && this.stack.forwarding) {
			let e = new Set(this.stack.activeIfs().map((e) => e.name));
			for (let [t, n] of this.ospfNeighbors) e.has(n.iface) || this.ospfNeighbors.delete(t);
			this.originateLsa(), this.scheduleHello(50);
		}
		if (e.eigrp) {
			let e = new Set(this.stack.activeIfs().map((e) => e.name));
			for (let [t, n] of this.eigrpNeighbors) e.has(n.iface) || this.eigrpNeighbors.delete(t);
			this.eigrpCompute(), this.dev.schedule(20, () => this.eigrpUpdate());
		}
	}
	ripIfs() {
		let e = this.cfg().rip;
		return e ? this.stack.activeIfs().filter((t) => e.networks.some((e) => p(t.ip, e, h(e)) || p(t.ip, e, h(t.ip)))) : [];
	}
	triggerRip() {
		this.ripTrigger ||= this.dev.schedule(800 + Math.random() * 400, () => {
			this.ripTrigger = void 0, this.ripSend();
		});
	}
	ripPeriodic() {
		this.cfg().rip && this.ripSend();
	}
	ripSend() {
		let e = this.cfg().rip;
		if (!e) return;
		let t = this.ripIfs(), n = this.stack.dynamic.get("rip") ?? [];
		for (let r of t) {
			if (e.passive.includes(r.name)) continue;
			let i = [], a = /* @__PURE__ */ new Map(), o = (t, n, o) => {
				let c = t, l = n;
				if (e.autoSummary || e.version === 1) {
					let e = h(t);
					!p(r.ip, t, e) && s(n) >= s(e) && (c = u(t, e), l = e);
				}
				let d = `${c}/${l}`, f = a.get(d);
				f === void 0 ? (a.set(d, i.length), i.push({
					network: c,
					mask: l,
					metric: o
				})) : i[f].metric = Math.min(i[f].metric, o);
			};
			for (let e of t) o(u(e.ip, e.mask), e.mask, 1);
			if (e.redistributeConnected) for (let e of this.stack.activeIfs()) o(u(e.ip, e.mask), e.mask, 1);
			let c = new Set(n.filter((e) => e.iface === r.name).map((e) => e.network + "/" + e.mask));
			for (let e of n) o(e.network, e.mask, c.has(e.network + "/" + e.mask) ? 16 : Math.min(16, e.metric + 1));
			let l = this.stack.routingTable();
			if (e.redistributeStatic) for (let e of l) e.code === "S" && e.prefix > 0 && o(e.network, e.mask, 1);
			e.defaultOriginate && l.some((e) => e.code === "S" && e.prefix === 0) && o("0.0.0.0", "0.0.0.0", 1);
			let d = this.ripAdvertised.get(r.name);
			this.ripAdvertised.set(r.name, i.filter((e) => e.metric < 16));
			for (let e of d ?? []) a.has(e.network + "/" + e.mask) || i.push({
				...e,
				metric: 16
			});
			i.length && this.stack.sendUdp(Ue, 520, 520, {
				kind: "rip",
				command: "response",
				version: 2,
				routes: i
			}, {
				iface: r,
				src: r.ip,
				ttl: 1
			});
		}
	}
	onRip(e, t, n) {
		if (this.cfg().rip && n.command === "response" && this.ripIfs().some((t) => t.name === e.name) && e.ip && e.mask && p(t.src, e.ip, e.mask) && !this.stack.isLocalIp(t.src)) {
			for (let r of n.routes) {
				let n = [
					r.network,
					r.mask,
					e.name,
					t.src
				].join("|");
				r.metric >= 16 ? this.ripCandidates.delete(n) : !Number.isInteger(r.metric) || r.metric < 1 || this.ripCandidates.set(n, {
					code: "R",
					network: r.network,
					mask: r.mask,
					prefix: s(r.mask),
					ad: 120,
					metric: r.metric,
					nextHop: t.src,
					iface: e.name,
					age: this.now,
					candidateDefault: r.mask === "0.0.0.0"
				});
			}
			this.selectRip() && this.triggerRip();
		}
	}
	selectRip() {
		let e = new Map(this.ripIfs().map((e) => [e.name, e])), t = new Set(this.stack.connectedRoutes().map((e) => e.network + "/" + e.mask)), n = /* @__PURE__ */ new Map();
		for (let [r, i] of this.ripCandidates) {
			let a = e.get(i.iface);
			if (!a || !p(i.nextHop, a.ip, a.mask) || this.now - i.age >= 18e4) {
				this.ripCandidates.delete(r);
				continue;
			}
			let o = i.network + "/" + i.mask;
			if (t.has(o)) continue;
			let s = n.get(o);
			!s || i.metric < s[0].metric ? n.set(o, [i]) : i.metric === s[0].metric && s.push(i);
		}
		let r = this.cfg().rip?.maximumPaths ?? 4, i = [...n.values()].flatMap((e) => e.sort(He).slice(0, r)), a = this.stack.dynamic.get("rip") ?? [];
		return this.stack.dynamic.set("rip", i), a.length !== i.length || a.some((e, t) => e.network !== i[t].network || e.mask !== i[t].mask || e.nextHop !== i[t].nextHop || e.iface !== i[t].iface || e.metric !== i[t].metric);
	}
	ripAge() {
		this.ripCandidates.size && this.selectRip() && this.triggerRip();
	}
	routerId() {
		let e = this.cfg(), t = e.ospf?.routerId ?? e.eigrp?.routerId;
		if (t) return t;
		let n = this.stack.interfaces().filter((e) => e.ip).map((e) => e.ip), r = this.stack.interfaces().filter((e) => e.ip && /^loopback/i.test(e.name)).map((e) => e.ip), a = r.length ? r : n;
		return a.length ? a.reduce((e, t) => i(t) > i(e) ? t : e) : "0.0.0.0";
	}
	ospfIfs() {
		let e = this.cfg().ospf;
		if (!e || !this.stack.forwarding) return [];
		let t = [];
		for (let n of this.stack.activeIfs()) {
			let r = this.ospfSettings(n.name)?.ospf, i = r?.pid === e.pid ? r : e.networks.find((e) => m(n.ip, e.network, e.wildcard));
			i && t.push({
				iface: n,
				area: i.area
			});
		}
		return t;
	}
	ospfCost(e) {
		let t = this.ospfSettings(e.name), n = t?.ospfCost ?? e.ospfCost;
		if (n) return n;
		if (/^loopback/i.test(e.name)) return 1;
		let r = this.cfg().ospf?.refBandwidth ?? 100, i = t?.bandwidth ?? this.speedOf(e.name) * 1e3;
		return Math.min(65535, Math.max(1, Math.floor(r * 1e3 / Math.max(1, i))));
	}
	ospfPassive(e) {
		let t = this.cfg().ospf;
		return /^loopback/i.test(e) || !!t?.passive.includes(e) || !!t?.passiveDefault && !t.activeExceptions?.includes(e);
	}
	timers(e) {
		let t = this.ospfSettings(e), n = t?.ospfHello ?? 10;
		return {
			hello: n,
			dead: t?.ospfDead ?? 4 * n
		};
	}
	ospfRejections() {
		let e = {
			area: 0,
			mask: 0,
			subnet: 0,
			timers: 0,
			duplicateRouterId: 0
		};
		for (let { reason: t } of this.rejectedOspfPeers()) e[t]++;
		return e;
	}
	rejectedOspfPeers() {
		return [...this.rejectedHellos.values()].filter(({ expires: e }) => e > this.now);
	}
	ospfSendTo(e, t) {
		this.stack.send({
			kind: "ipv4",
			id: A(),
			src: e.ip,
			dst: We,
			ttl: 1,
			protocol: "ospf",
			payload: t
		}, { iface: e });
	}
	scheduleHello(e, t = !1) {
		this.helloTimer?.cancel(), t && this.helloDue.clear(), this.helloTimer = this.dev.schedule(Math.max(e, 1), () => this.ospfHello());
	}
	ospfHello() {
		let e = this.cfg().ospf;
		if (!e || !this.running || !this.stack.forwarding) return;
		let t = this.routerId(), n = !1, r = this.now + 1e4;
		for (let [e, t] of this.rejectedHellos) t.expires <= this.now && this.rejectedHellos.delete(e);
		for (let [t, i] of this.ospfNeighbors) {
			let a = i.lastHello + i.dead * 1e3;
			this.now >= a ? (this.ospfNeighbors.delete(t), this.dev.log(`%OSPF-5-ADJCHG: Process ${e.pid}, Nbr ${i.rid} on ${i.iface} from ${i.state} to DOWN, Neighbor Down: Dead timer expired`), n = !0) : r = Math.min(r, a);
		}
		let i = this.ospfIfs(), a = JSON.stringify([i.map(({ iface: e, area: t }) => [
			e.name,
			e.ip,
			e.mask,
			t,
			this.ospfCost(e)
		]), this.announceDefault()]);
		a !== this.ospfIfSig && (this.ospfIfSig = a, n = !0);
		for (let { iface: e, area: n } of i) {
			if (this.ospfPassive(e.name)) continue;
			let i = this.helloDue.get(e.name) ?? 0;
			if (i <= this.now) {
				let { hello: r, dead: a } = this.timers(e.name), o = [...this.ospfNeighbors.values()].filter((t) => t.iface === e.name).map((e) => e.rid);
				this.ospfSendTo(e, {
					kind: "ospf",
					type: "hello",
					routerId: t,
					area: n,
					neighbors: o,
					networkMask: e.mask,
					helloInterval: r,
					deadInterval: a
				}), i = this.now + r * 1e3, this.helloDue.set(e.name, i);
			}
			r = Math.min(r, i);
		}
		n && this.originateLsa(), this.scheduleHello(r - this.now);
	}
	onOspfOrEigrp(e, t) {
		let n = t.payload;
		if (n.kind === "eigrp") return this.onEigrp(e, t, n);
		if (n.kind !== "ospf") return;
		let r = this.cfg().ospf;
		if (!r) return;
		let i = this.ospfIfs().find((t) => t.iface.name === e.name);
		if (!i || this.ospfPassive(e.name)) return;
		let a = this.routerId(), o = `${e.name}|${n.routerId}`;
		if (n.type === "hello") {
			let { hello: s, dead: c } = this.timers(e.name), l = e.name + "|" + t.src, u = (r) => {
				this.rejectedHellos.set(l, {
					reason: r,
					expires: this.now + c * 1e3,
					iface: e.name,
					rid: n.routerId,
					src: t.src
				});
			};
			if (n.area !== i.area) return u("area");
			if (n.routerId === a) return u("duplicateRouterId");
			if (!e.pointToPoint) {
				if (!p(t.src, e.ip, e.mask)) return u("subnet");
				if (n.networkMask !== e.mask) return u("mask");
			}
			if (n.helloInterval !== s || n.deadInterval !== c) return u("timers");
			this.rejectedHellos.delete(l);
			let d = this.ospfNeighbors.get(o), f = (n.neighbors ?? []).includes(a);
			d || (d = {
				area: i.area,
				rid: n.routerId,
				ip: t.src,
				iface: e.name,
				state: "INIT",
				lastHello: this.now,
				priority: 1,
				fullSince: 0,
				hello: s,
				dead: c,
				localIp: e.ip,
				mask: n.networkMask
			}, this.ospfNeighbors.set(o, d), this.helloDue.delete(e.name), this.scheduleHello(5));
			let m = d.ip !== t.src;
			if (d.lastHello = this.now, d.ip = t.src, !f && d.state === "FULL") d.state = "INIT", this.originateLsa();
			else if (f && (d.state !== "FULL" || m)) {
				d.state = "FULL", d.fullSince = this.now, this.dev.log(`%OSPF-5-ADJCHG: Process ${r.pid}, Nbr ${d.rid} on ${e.name} from LOADING to FULL, Loading Done`), this.originateLsa();
				for (let t of this.lsdb.values()) this.ospfSendTo(e, {
					kind: "ospf",
					type: "lsu",
					routerId: a,
					area: i.area,
					lsa: t
				});
			}
		} else if (n.type === "lsu" && n.lsa) {
			let r = this.ospfNeighbors.get(o);
			if (!r || r.ip !== t.src || r.area !== n.area) return;
			let i = this.lsdb.get(n.lsa.routerId);
			if (n.lsa.routerId === a) {
				(!i || n.lsa.seq > i.seq) && (this.ospfSeq = Math.max(this.ospfSeq, n.lsa.seq + 1), this.originateLsa());
				return;
			}
			if (i && i.seq >= n.lsa.seq) return;
			this.lsdb.set(n.lsa.routerId, n.lsa), this.flood(n.lsa, e.name), this.scheduleSpf();
		}
	}
	flood(e, t) {
		let n = this.routerId();
		for (let { iface: r, area: i } of this.ospfIfs()) r.name !== t && [...this.ospfNeighbors.values()].some((e) => e.iface === r.name && e.state === "FULL") && this.ospfSendTo(r, {
			kind: "ospf",
			type: "lsu",
			routerId: n,
			area: i,
			lsa: e
		});
	}
	announceDefault() {
		return this.cfg().ospf?.defaultOriginate && this.stack.routingTable().some((e) => e.prefix === 0 && e.code !== "O");
	}
	originateLsa() {
		if (!this.cfg().ospf) return;
		let e = this.routerId(), t = this.ospfIfs();
		for (let [e, n] of this.ospfNeighbors) {
			let r = t.find(({ iface: e, area: t }) => e.name === n.iface && t === n.area), { hello: i, dead: a } = this.timers(n.iface);
			r && !this.ospfPassive(n.iface) && n.localIp === r.iface.ip && n.hello === i && n.dead === a && (r.iface.pointToPoint || r.iface.mask === n.mask && p(n.ip, r.iface.ip, r.iface.mask)) || this.ospfNeighbors.delete(e);
		}
		let n = [];
		for (let { iface: e, area: r } of t) {
			let t = this.ospfCost(e);
			n.push({
				network: u(e.ip, e.mask),
				mask: e.mask,
				cost: t
			});
			for (let i of this.ospfNeighbors.values()) i.iface === e.name && i.state === "FULL" && n.push({
				network: i.ip,
				mask: "255.255.255.255",
				cost: t,
				neighbor: i.rid,
				localIp: e.ip,
				area: r
			});
		}
		this.announceDefault() && n.push({
			network: "0.0.0.0",
			mask: "0.0.0.0",
			cost: 1
		});
		let r = {
			routerId: e,
			seq: this.ospfSeq++,
			area: t[0]?.area ?? 0,
			links: n
		};
		this.lsdb.set(e, r), this.flood(r), this.scheduleSpf();
	}
	scheduleSpf() {
		this.spfPending ||= this.dev.schedule(50, () => {
			this.spfPending = void 0, this.spf();
		});
	}
	spf() {
		let e = this.cfg().ospf;
		if (!e) return;
		let t = this.routerId(), n = /* @__PURE__ */ new Map([[t, 0]]), r = /* @__PURE__ */ new Map(), i = /* @__PURE__ */ new Set();
		for (;;) {
			let e, a = 1e400;
			for (let [t, r] of n) !i.has(t) && r < a && (a = r, e = t);
			if (!e) break;
			i.add(e);
			let o = this.lsdb.get(e);
			if (o) for (let s of o.links) {
				if (!s.neighbor || i.has(s.neighbor)) continue;
				let o = this.lsdb.get(s.neighbor);
				if (!o || !o.links.some((t) => t.neighbor === e && t.network === s.localIp && t.localIp === s.network && t.area === s.area)) continue;
				let c = a + s.cost, l = n.get(s.neighbor) ?? 1e400;
				if (c > l) continue;
				let u = c < l ? /* @__PURE__ */ new Map() : r.get(s.neighbor);
				if (e === t) {
					let e = [...this.ospfNeighbors.values()].find((e) => e.rid === s.neighbor && e.ip === s.network && e.localIp === s.localIp && e.area === s.area && e.state === "FULL");
					if (!e) continue;
					u.set(e.iface + "|" + e.ip, e);
				} else for (let [t, n] of r.get(e)) u.set(t, n);
				n.set(s.neighbor, c), r.set(s.neighbor, u);
			}
		}
		let a = new Set(this.stack.connectedRoutes().map((e) => e.network + "/" + e.mask)), o = /* @__PURE__ */ new Map();
		for (let [e, i] of n) if (e !== t) for (let t of this.lsdb.get(e).links) {
			let n = t.network + "/" + t.mask;
			if (t.neighbor || a.has(n)) continue;
			let c = t.mask === "0.0.0.0", l = i + t.cost, u = o.get(n);
			if (!(u && u.cost < l)) {
				(!u || l < u.cost) && (u = {
					cost: l,
					hops: /* @__PURE__ */ new Map()
				}, o.set(n, u));
				for (let [n, i] of r.get(e)) u.hops.set(n, {
					code: "O",
					network: t.network,
					mask: t.mask,
					prefix: s(t.mask),
					ad: 110,
					metric: c ? t.cost : l,
					nextHop: i.ip,
					iface: i.iface,
					...c ? {
						subtype: "E2",
						candidateDefault: !0
					} : {}
				});
			}
		}
		this.ospfCandidates = [];
		let c = (e) => [
			e.network,
			e.mask,
			e.iface,
			e.nextHop,
			e.metric,
			e.subtype
		].join("|"), l = new Map((this.stack.dynamic.get("ospf") ?? []).map((e) => [c(e), e.age])), u = [], d = new Map([...this.ospfNeighbors.values()].map((e) => [e.iface + "|" + e.ip, e.fullSince])), f = (e) => d.get(e.iface + "|" + e.nextHop) ?? 1e400;
		for (let { hops: t } of o.values()) {
			let n = [...t.values()].sort(He);
			this.ospfCandidates.push(...n);
			let r = e.maximumPaths ?? 6;
			n.length > r && n.sort((e, t) => Number(l.has(c(t))) - Number(l.has(c(e))) || f(e) - f(t) || He(e, t));
			for (let e of n.slice(0, r).sort(He)) e.age = l.get(c(e)) ?? this.now, u.push(e);
		}
		this.stack.dynamic.set("ospf", u);
	}
	eigrpIfs() {
		let e = this.cfg().eigrp;
		return e ? this.stack.activeIfs().filter((t) => e.networks.some((e) => e.wildcard ? m(t.ip, e.network, e.wildcard) : p(t.ip, e.network, h(e.network)))) : [];
	}
	eigrpSend(e, t) {
		this.stack.send({
			kind: "ipv4",
			id: A(),
			src: e.ip,
			dst: Ge,
			ttl: 1,
			protocol: "eigrp",
			payload: t
		}, { iface: e });
	}
	eigrpHello() {
		let e = this.cfg().eigrp;
		if (!e) return;
		let t = !1;
		for (let [n, r] of this.eigrpNeighbors) this.now - r.lastHello > 15e3 && (this.eigrpNeighbors.delete(n), this.dev.log(`%DUAL-5-NBRCHANGE: EIGRP-IPv4 ${e.asn}: Neighbor ${r.ip} (${r.iface}) is down: holding time expired`), t = !0);
		for (let t of this.eigrpIfs()) e.passive.includes(t.name) || this.eigrpSend(t, {
			kind: "eigrp",
			type: "hello",
			asn: e.asn,
			routerId: this.routerId()
		});
		t && (this.eigrpCompute(), this.eigrpUpdate());
	}
	eigrpUpdate() {
		let e = this.cfg().eigrp;
		if (!e) return;
		let t = this.stack.dynamic.get("eigrp") ?? [];
		for (let n of this.eigrpIfs()) {
			if (e.passive.includes(n.name)) continue;
			let r = [];
			for (let e of this.eigrpIfs()) {
				let { bw: t, delay: n } = Ke(this.speedOf(e.name));
				r.push({
					network: u(e.ip, e.mask),
					mask: e.mask,
					bw: t,
					delay: n
				});
			}
			for (let e of t) e.iface !== n.name && e.eigrp && r.push({
				network: e.network,
				mask: e.mask,
				bw: e.eigrp.bw,
				delay: e.eigrp.delay
			});
			if (e.redistributeStatic) for (let e of this.stack.routingTable()) e.code === "S" && r.push({
				network: e.network,
				mask: e.mask,
				bw: 1544,
				delay: 2e3
			});
			this.eigrpSend(n, {
				kind: "eigrp",
				type: "update",
				asn: e.asn,
				routerId: this.routerId(),
				routes: r
			});
		}
	}
	onEigrp(e, t, n) {
		let r = this.cfg().eigrp;
		if (!r || n.asn !== r.asn || !this.eigrpIfs().some((t) => t.name === e.name) || r.passive.includes(e.name)) return;
		let i = `${e.name}|${t.src}`, a = this.eigrpNeighbors.get(i);
		if (a || (a = {
			ip: t.src,
			iface: e.name,
			lastHello: this.now,
			uptime: this.now,
			routes: []
		}, this.eigrpNeighbors.set(i, a), this.dev.log(`%DUAL-5-NBRCHANGE: EIGRP-IPv4 ${r.asn}: Neighbor ${t.src} (${e.name}) is up: new adjacency`), this.dev.schedule(10, () => {
			this.eigrpHello(), this.eigrpUpdate();
		})), a.lastHello = this.now, n.type === "update" && n.routes) {
			let e = JSON.stringify(a.routes);
			a.routes = n.routes, e !== JSON.stringify(a.routes) && this.eigrpCompute() && this.dev.schedule(20, () => this.eigrpUpdate());
		}
	}
	eigrpCompute() {
		if (!this.cfg().eigrp) return !1;
		let e = this.stack.connectedRoutes(), t = /* @__PURE__ */ new Map();
		for (let n of this.eigrpNeighbors.values()) {
			let { bw: r, delay: i } = Ke(this.speedOf(n.iface));
			for (let a of n.routes) {
				if (e.some((e) => e.network === a.network && e.mask === a.mask)) continue;
				let o = Math.min(r, a.bw), c = a.delay + i, l = Je(o, c), u = `${a.network}/${a.mask}`, d = t.get(u);
				d && d.metric <= l || c > 0xffffff || t.set(u, {
					code: "D",
					network: a.network,
					mask: a.mask,
					prefix: s(a.mask),
					ad: 90,
					metric: l,
					nextHop: n.ip,
					iface: n.iface,
					eigrp: {
						bw: o,
						delay: c
					}
				});
			}
		}
		let n = [...t.values()], r = this.stack.dynamic.get("eigrp") ?? [], i = JSON.stringify(r.map((e) => [
			e.network,
			e.mask,
			e.metric,
			e.nextHop
		])) !== JSON.stringify(n.map((e) => [
			e.network,
			e.mask,
			e.metric,
			e.nextHop
		]));
		return this.stack.dynamic.set("eigrp", n), i;
	}
};
function Je(e, t) {
	return Math.floor((1e7 / e + t) * 256);
}
// src/engine/devices/acl.ts
function Ye(e) {
	return e >= 1 && e <= 99 || e >= 1300 && e <= 1999 ? "standard" : e >= 100 && e <= 199 || e >= 2e3 && e <= 2699 ? "extended" : null;
}
var Xe = {
	ftp: 21,
	"ftp-data": 20,
	ssh: 22,
	telnet: 23,
	smtp: 25,
	domain: 53,
	www: 80,
	http: 80,
	pop3: 110,
	ntp: 123,
	https: 443,
	bootps: 67,
	bootpc: 68,
	tftp: 69,
	snmp: 161,
	syslog: 514,
	rip: 520
}, Ze = [
	"echo",
	"echo-reply",
	"unreachable",
	"time-exceeded"
];
function Qe(e, t) {
	if (!e) return !0;
	if (t === void 0) return !1;
	switch (e.op) {
		case "eq": return t === e.a;
		case "neq": return t !== e.a;
		case "gt": return t > e.a;
		case "lt": return t < e.a;
		case "range": return t >= e.a && t <= (e.b ?? e.a);
	}
}
function $e(e, t) {
	if (e.action === "remark" || !m(t.src, e.src.addr, e.src.wc) || e.dst && !m(t.dst, e.dst.addr, e.dst.wc) || e.protocol !== "ip" && e.protocol !== t.protocol) return !1;
	let n = t.payload;
	if (e.protocol === "tcp" || e.protocol === "udp") {
		let t = n.kind === "tcp" || n.kind === "udp" ? n.srcPort : void 0, r = n.kind === "tcp" || n.kind === "udp" ? n.dstPort : void 0;
		if (!Qe(e.srcPort, t) || !Qe(e.dstPort, r) || e.established && n.kind === "tcp" && !(n.flags.ack || n.flags.rst)) return !1;
	}
	return !(e.protocol === "icmp" && e.icmpType && n.kind === "icmp" && (n.type === "echo-request" ? "echo" : n.type === "dest-unreachable" ? "unreachable" : n.type) !== e.icmpType);
}
var et = class {
	cfg;
	constructor(e) {
		this.cfg = e;
	}
	permits(e, t) {
		let n = this.cfg()[e];
		if (!n) return !0;
		for (let e of n.entries) if ($e(e, t)) return e.matches = (e.matches ?? 0) + 1, e.action === "permit";
		return !1;
	}
	matches(e, t) {
		let n = this.cfg()[e];
		if (!n) return !1;
		for (let e of n.entries) if ($e(e, t)) return e.action === "permit";
		return !1;
	}
};
function tt(e) {
	return e.wc === "255.255.255.255" ? "any" : e.wc === "0.0.0.0" ? `host ${e.addr}` : `${e.addr} ${e.wc}`;
}
function nt(e) {
	return e ? e.op === "range" ? ` range ${e.a} ${e.b}` : ` ${e.op} ${e.a}` : "";
}
function rt(e, t) {
	if (t.action === "remark") return `remark ${t.remark ?? ""}`;
	if (e.type === "standard") return `${t.action} ${tt(t.src)}${t.log ? " log" : ""}`;
	let n = `${t.action} ${t.protocol} ${tt(t.src)}${nt(t.srcPort)} ${tt(t.dst ?? {
		addr: "0.0.0.0",
		wc: "255.255.255.255"
	})}${nt(t.dstPort)}`;
	return t.icmpType && (n += ` ${t.icmpType}`), t.established && (n += " established"), t.log && (n += " log"), n;
}
// src/engine/devices/channel.ts
var it = 2e3;
function at(e) {
	return e === "on" ? "-" : e === "active" || e === "passive" ? "LACP" : "PAgP";
}
function ot(e) {
	return e === "active" || e === "desirable";
}
function st(e, t) {
	return e === "on" ? t === "on" : at(e) === at(t) && (ot(e) || ot(t));
}
function ct(e) {
	let t = e.peer;
	if (!t || t.device === e.device || t.device.kind !== "switch" && t.device.kind !== "l3switch") return;
	let n = t.device;
	return n.channels.get(n.portCfg(t).channelGroup ?? 0);
}
function lt(e, t) {
	if (e === "all" || t === "all") return e === t;
	let n = new Set(e);
	return n.size === new Set(t).size && t.every((e) => n.has(e));
}
function ut(e) {
	return !e.link || !e.peer ? "not connected" : !e.device.powered || !e.peer.device.powered ? "device powered off" : !e.adminUp || !e.peer.adminUp ? "physical port disabled" : e.link.compatible ? e.link.speedMismatch ? "speed mismatch" : "physical port unavailable" : "incompatible media or cabling";
}
var dt = class e extends N {
	sw;
	group;
	learned = /* @__PURE__ */ new Map();
	members = [];
	active = [];
	states = [];
	protocol = "unknown";
	constructor(e, t) {
		super(e, "Port-channel" + t, "Po" + t, "copper", 0, e.cfg.macs["Port-channel" + t]), this.sw = e, this.group = t, this.stpState = "disabled";
	}
	get isUp() {
		return this.adminUp && this.sw.powered && this.active.some((e) => e.isUp);
	}
	get peer() {
		return this.active.length ? ct(this.active[0]) : void 0;
	}
	get cfg() {
		return this.sw.portCfg(this);
	}
	get now() {
		return this.sw.net?.time ?? 0;
	}
	sendControl(e, t) {
		let n = this.sw.portCfg(e).channelMode;
		if (!n || n === "on" || !e.isUp || !this.adminUp || !(t || ot(n))) return;
		let r = n === "active" || n === "passive" ? "LACP" : "PAgP";
		this.sw.send(e, {
			uid: E(),
			src: e.mac,
			dst: r === "LACP" ? "01:80:c2:00:00:02" : "01:00:0c:cc:cc:cc",
			type: "channel",
			payload: {
				kind: "channel",
				protocol: r,
				mode: n,
				group: this.group,
				response: t
			}
		});
	}
	hello() {
		for (let e of this.members) this.sendControl(e, !1);
	}
	receiveControl(e, t) {
		let n = this.sw.portCfg(e).channelMode;
		this.adminUp && e.isUp && e.peer && n && st(n, t.mode) && at(n) === t.protocol && ((t.response ? !ot(n) : !ot(t.mode)) || ((!ot(n) || t.response) && this.learned.set(e, {
			peer: e.peer,
			localMode: n,
			pdu: t,
			time: this.now
		}), t.response || this.sendControl(e, !0), this.sw.refreshChannels(), ct(e)?.sw.refreshChannels()));
	}
	heard(e, t) {
		let n = this.learned.get(e);
		return n && n.peer === e.peer && n.localMode === this.sw.portCfg(e).channelMode && n.pdu.group === t.group && n.pdu.mode === t.sw.portCfg(n.peer).channelMode && this.now - n.time < 6e3;
	}
	localIssue(e) {
		let t = this.sw.portCfg(e);
		if (!this.adminUp) return "logical interface disabled";
		if (!t.channelMode) return "channel mode unknown";
		if (this.protocol === "mixed") return "mixed protocols";
		if (this.protocol === "unknown") return "channel mode unknown";
		if (e.oper.duplex !== "full") return "requires full duplex";
		if (t.routed !== this.cfg.routed || t.ip) return "routed member mismatch";
		if (!t.routed) {
			if (t.mode !== "dynamic" && this.cfg.mode !== "dynamic" && t.mode !== this.cfg.mode) return "switchport mode mismatch";
			if (this.cfg.mode === "trunk" && (t.nativeVlan !== this.cfg.nativeVlan || !lt(t.allowed, this.cfg.allowed))) return "trunk VLAN mismatch";
			if (this.cfg.mode !== "trunk" && (t.accessVlan !== this.cfg.accessVlan || t.voiceVlan !== this.cfg.voiceVlan)) return "access VLAN mismatch";
		}
		let n = ct(e);
		for (let t of this.members) {
			if (!t.isUp || t === e) continue;
			if (t.oper.speed !== e.oper.speed) return "mixed speeds";
			let r = ct(t);
			if (r && r !== n) return "multiple partners or partner groups";
		}
	}
	issue(e) {
		let t = e.peer, n = ct(e);
		if (!t || !n) return "missing partner";
		let r = this.localIssue(e);
		if (r) return r;
		let i = n.localIssue(t);
		if (i) return "peer: " + i;
		let a = this.sw.portCfg(e).channelMode;
		if (!st(a, n.sw.portCfg(t).channelMode)) return "incompatible negotiation modes";
		if (a !== "on" && !(this.heard(e, n) && n.heard(t, this))) return "waiting for partner";
	}
	diagnostics() {
		if (!this.members.length) return ["no-members"];
		let t = [];
		this.active.length ? this.states.some((e) => e.state === "s" || e.state === "D") && t.push("degraded") : t.push("no-active-members"), this.adminUp || t.push("logical-shutdown"), this.members.length === 1 && t.push("single-member");
		let n = this.peer;
		if (!(n instanceof e)) return t;
		let r = this.sw.opMode(this);
		return r === n.sw.opMode(n) ? r === "trunk" ? (this.cfg.nativeVlan !== n.cfg.nativeVlan && t.push("native-vlan-mismatch"), lt(this.cfg.allowed, n.cfg.allowed) || t.push("trunk-allowed-mismatch")) : r === "access" && this.cfg.accessVlan !== n.cfg.accessVlan && t.push("access-vlan-mismatch") : t.push("mode-mismatch"), t;
	}
	selectForwarders() {
		let e = this.states.filter((e) => e.state === "P");
		if (e.length <= 8) return;
		let t = ct(e[0].port).sw, n = ((this.sw.cfg.lacpPriority ?? 32768) - (t.cfg.lacpPriority ?? 32768) || this.sw.ports[0].mac.localeCompare(t.ports[0].mac) || this.sw.id.localeCompare(t.id)) < 0 ? this.sw : t, r = (e) => {
			let t = n === this.sw ? e.port : e.port.peer;
			return (n.portCfg(t).lacpPriority ?? 32768) * 1024 + n.portNumber(t);
		};
		e.sort((e, t) => r(e) - r(t));
		for (let t = 8; t < e.length; t++) {
			let n = e[t];
			this.protocol === "LACP" && t < 16 ? n.state = "H" : (n.state = "s", n.reason = "member limit exceeded");
		}
	}
	refresh() {
		let e = new Set(this.members.map((e) => this.sw.portCfg(e).channelMode));
		this.protocol = !e.size || e.has(void 0) ? "unknown" : e.size === 1 ? at([...e][0]) : "mixed", this.adminUp = !this.cfg.shutdown && !this.cfg.errDisabled, this.description = this.cfg.description, this.mtu = this.sw.cfg.mtu ?? 1500;
		for (let e of this.learned.keys()) this.adminUp && e.isUp && this.members.includes(e) || this.learned.delete(e);
		this.states = this.members.map((e) => {
			if (!e.isUp) return {
				port: e,
				state: "D",
				reason: ut(e)
			};
			let t = this.issue(e);
			return t ? {
				port: e,
				state: "s",
				reason: t
			} : {
				port: e,
				state: "P"
			};
		}), this.selectForwarders();
		let t = this.states.filter((e) => e.state === "P").map((e) => e.port), n = t.length !== this.active.length || t.some((e, t) => e !== this.active[t]);
		return this.active = t, this.speed = t.reduce((e, t) => e + t.oper.speed, 0), n;
	}
	reset() {
		this.learned.clear(), this.active = [], this.states = [], this.stpState = "disabled";
	}
	transmit(e) {
		if (!this.isUp) return;
		let t = e.payload.kind === "ipv4" ? e.payload.src + "|" + e.payload.dst : e.src + "|" + e.dst, n = 0;
		for (let e = 0; e < t.length; e++) n = Math.imul(n, 31) + t.charCodeAt(e) >>> 0;
		let r = this.active[n % this.active.length];
		this.stats.outPackets++, this.stats.outBytes += T(e), this.sw.send(r, e);
	}
};
// src/engine/devices/dhcpSnooping.ts
function ft(e, t, n) {
	let r = new Set(e);
	if (!t) {
		if (n) return [];
		throw Error("Incomplete command.");
	}
	for (let e of t.split(",")) {
		let [t, i = t] = e.split("-").map(Number);
		if (!Number.isInteger(t) || !Number.isInteger(i) || t < 1 || i > 4094 || t > i) throw Error("Invalid DHCP snooping VLAN range");
		for (let e = t; e <= i; ++e) n ? r.delete(e) : r.add(e);
	}
	return [...r].sort((e, t) => e - t);
}
var pt = class {
	active = /* @__PURE__ */ new Set();
	requests = /* @__PURE__ */ new Map();
	leases = /* @__PURE__ */ new Map();
	dropped = 0;
	forwarded = 0;
	reset() {
		this.requests.clear(), this.leases.clear(), this.dropped = this.forwarded = 0;
	}
	prune(e) {
		for (let t of [this.requests, this.leases]) for (let [n, r] of t) e(r) || t.delete(n);
	}
	forgetPort(e) {
		this.prune((t) => t.port !== e);
	}
	configure(e) {
		this.active.clear();
		let t = e.cfg.dhcpSnooping;
		if (t?.enabled) for (let n of t.vlans) n in e.cfg.vlans && this.active.add(n);
		this.prune((t) => {
			let n = e.port(t.port);
			return !!n && this.active.has(t.vlan) && !e.portCfg(n).dhcpSnoopingTrust && !e.portCfg(n).shutdown && e.portVlans(n).includes(t.vlan);
		});
	}
	bindings(e) {
		return this.prune((t) => t.expires > e), [...this.leases.values()];
	}
	inspect(e, t, n, r, i) {
		if (!this.active.has(e)) return;
		let a = r.payload;
		if (a.kind !== "ipv4" || a.payload.kind !== "udp") return;
		let o = a.payload, s = o.data;
		if (s.kind !== "dhcp") return;
		let c = e + "|" + s.clientMac, l = (n) => (this.dropped++, "DHCP snooping: " + n + " on " + t + " VLAN " + e);
		if (s.type === "offer" || s.type === "ack" || s.type === "nak") {
			if (!n) return l("server reply from an untrusted port");
			let t = this.requests.get(c);
			if (o.dstPort === 68 && t && t.xid === s.xid && t.expires > i && (!t.server || t.server === s.serverIp)) {
				if (s.type === "nak") this.requests.delete(c), this.leases.delete(c);
				else if (s.type === "ack" && s.yourIp && (!t.ip || t.ip === s.yourIp)) {
					this.requests.delete(c);
					let n = i + (s.lease ?? 86400) * 1e3;
					n > i ? this.leases.set(c, {
						vlan: e,
						mac: s.clientMac,
						port: t.port,
						ip: s.yourIp,
						expires: n
					}) : this.leases.delete(c);
				}
			}
		} else if (!n) {
			if (s.relayIp && s.relayIp !== "0.0.0.0") return l("relay request from an untrusted port");
			if (r.src !== s.clientMac) return l("client MAC mismatch");
			if (s.type === "request") this.requests.set(c, {
				port: t,
				vlan: e,
				mac: s.clientMac,
				xid: s.xid,
				expires: i + 6e4,
				ip: s.requestedIp ?? s.clientIp,
				server: s.serverIp
			});
			else if (s.type === "release") {
				let e = this.leases.get(c);
				if (e && e.expires > i && (e.port !== t || s.clientIp && s.clientIp !== e.ip)) return l("release does not match the client binding");
				this.requests.delete(c), this.leases.delete(c);
			}
		}
		this.forwarded++;
	}
};
// src/engine/devices/switch.ts
function mt() {
	return {
		mode: "dynamic",
		accessVlan: 1,
		nativeVlan: 1,
		allowed: "all",
		shutdown: !1,
		description: "",
		portfast: !1,
		bpduguard: !1,
		routed: !1,
		security: {
			enabled: !1,
			max: 1,
			sticky: !1,
			violation: "shutdown",
			macs: []
		},
		speed: "auto",
		duplex: "auto"
	};
}
var ht = {
	1: "default",
	1002: "fddi-default",
	1003: "token-ring-default",
	1004: "fddinet-default",
	1005: "trnet-default"
}, I = class e extends Ie {
	kind;
	model;
	mdi = "mdix";
	autoMdix = !1;
	channels = /* @__PURE__ */ new Map();
	channelTimer;
	layer3;
	get capabilities() {
		return this.layer3 && this.cfg.ipRouting ? "R S" : "S";
	}
	cfg;
	macTable = /* @__PURE__ */ new Map();
	stp = /* @__PURE__ */ new Map();
	vlanTrees = /* @__PURE__ */ new Map();
	sviMacs = /* @__PURE__ */ new Map();
	stack;
	routing;
	standby;
	dhcpServer;
	snooping = new pt();
	acl;
	sviIfs = /* @__PURE__ */ new Map();
	routedIfs = /* @__PURE__ */ new Map();
	forwardDelay = 15e3;
	helloTime = 2e3;
	maxAge = 2e4;
	static modules = /* @__PURE__ */ new WeakMap();
	embedded;
	static fabricFor(t) {
		return t.device instanceof e ? t.device : e.modules.get(t);
	}
	constructor(t, n, r = !1, i = 24, a) {
		if (super(t, n), this.layer3 = r, this.kind = r ? "l3switch" : "switch", this.model = r ? "Multilayer Switch 24G" : "Access Switch 24", a) {
			this.embedded = a;
			for (let t of a.ports) this.ports.push(t), e.modules.set(t, this);
		} else if (r) {
			for (let e = 1; e <= i; e++) this.ports.push(new N(this, `GigabitEthernet1/0/${e}`, `Gi1/0/${e}`, "copper", 1e3));
			for (let e = 1; e <= 4; e++) this.ports.push(new N(this, `GigabitEthernet1/1/${e}`, `Gi1/1/${e}`, "fiber", 1e3));
		} else {
			for (let e = 1; e <= i; e++) this.ports.push(new N(this, `FastEthernet0/${e}`, `Fa0/${e}`, "copper", 100));
			for (let e = 1; e <= 2; e++) this.ports.push(new N(this, `GigabitEthernet0/${e}`, `Gi0/${e}`, "copper", 1e3));
		}
		a || this.ports.push(new N(this, "Console", "Con0", "console", 0)), this.cfg = this.defaultConfig(), this.stack = new de(this, !1, () => this.l3Interfaces()), this.stack.dropOnArpMiss = !1, this.routing = new qe(this, this.stack, () => this.cfg.routing), this.routing.ospfSettings = (e) => e.startsWith("Vlan") ? this.cfg.svis[Number(e.slice(4))] : this.cfg.ports[e], this.routing.speedOf = (e) => this.port(e)?.oper.speed ?? 100, this.dhcpServer = new pe(this.stack), this.standby = new je(this.stack, () => this.cfg.standby ?? {}), this.acl = new et(() => this.cfg.acls), this.stack.hooks.filter = (e, t, n) => {
			let r = Number(t.name.replace(/^Vlan/, "")), i = this.cfg.svis[r], a = e === "in" ? i?.aclIn : i?.aclOut;
			return !a || this.acl.permits(a, n);
		}, this.stack.hooks.onConflict = (e, t, n) => this.log(`%IP-4-DUPADDR: Duplicate address ${e} on ${n.name}, sourced by ${y(t)}`), this.stack.hooks.onBroadcast = (e, t) => {
			let n = Number(e.name.replace(/^Vlan/, "")), r = this.cfg.svis[n]?.helpers ?? [];
			this.cfg.serviceDhcp !== !1 && r.length && this.cfg.ipRouting && me(this.stack, e, t, r);
		}, this.stack.udp.set(67, (e, t, n) => {
			t.data.kind === "dhcp" && (he(this.stack, t.data) || this.dhcpServer.handle(n, e, t.data));
		}), this.applyConfig();
	}
	defaultConfig() {
		let e = {};
		for (let t of this.ports) t.media !== "console" && (e[t.name] = mt());
		return {
			hostname: this.hostname,
			ios: Fe(),
			dhcpPools: [],
			dhcpExcluded: [],
			vlans: { ...ht },
			ports: e,
			svis: { 1: {
				shutdown: !0,
				description: "",
				helpers: []
			} },
			stp: {
				enabled: !0,
				priority: 32768,
				mode: "pvst"
			},
			ipRouting: !1,
			routes: [],
			routing: Re(),
			vtp: {
				mode: "server",
				domain: ""
			},
			macAging: 300,
			acls: {},
			macs: {}
		};
	}
	portCfg(e) {
		let t = typeof e == "string" ? e : e.name, n = this.cfg.ports[t];
		return n ||= this.cfg.ports[t] = mt(), n;
	}
	port(e) {
		let t = /^(?:po|port-channel)(\d+)$/i.exec(e);
		return t ? this.channels.get(Number(t[1])) : super.port(e);
	}
	send(e, t) {
		e instanceof dt ? e.transmit(t) : super.send(e, t);
	}
	forwardingPorts() {
		return this.channels.size ? [...this.ports.filter((e) => !this.cfg.ports[e.name]?.channelGroup), ...this.channels.values()] : this.ports;
	}
	portNumber(e) {
		return e instanceof dt ? this.ports.length + e.group : this.ports.indexOf(e) + 1;
	}
	etherChannels() {
		return [...this.channels.values()].map((e) => ({
			group: e.group,
			port: e,
			routed: this.portCfg(e).routed,
			protocol: e.protocol,
			members: e.states
		}));
	}
	retirePort(e) {
		for (let t of [this.stp, ...this.vlanTrees.values()]) t.get(e)?.timer?.cancel(), t.delete(e);
		this.routedIfs.delete(e.name);
		for (let [t, n] of this.macTable) n.port === e && n.type === "dynamic" && this.macTable.delete(t);
	}
	configureChannels() {
		let e = /* @__PURE__ */ new Map();
		for (let t of this.ports) {
			let n = this.cfg.ports[t.name];
			if (!n?.channelGroup) continue;
			let r = n.channelGroup;
			e.has(r) || e.set(r, []), e.get(r).push(t);
			let i = "Port-channel" + r, a = this.cfg.ports[i] ??= {
				...mt(),
				channelInherited: !0
			};
			a.channelInherited && e.get(r).length === 1 && Object.assign(a, {
				routed: n.routed,
				mode: n.mode,
				accessVlan: n.accessVlan,
				voiceVlan: n.voiceVlan,
				nativeVlan: n.nativeVlan,
				allowed: structuredClone(n.allowed),
				stpCost: n.stpCost
			}), (this.stp.has(t) || this.routedIfs.has(t.name)) && this.retirePort(t);
		}
		for (let [e, t] of this.channels) this.cfg.ports[t.name] || (this.retirePort(t), this.channels.delete(e));
		for (let t of Object.keys(this.cfg.ports)) {
			let n = /^Port-channel([1-9]|[1-3][0-9]|4[0-8])$/.exec(t);
			if (!n) continue;
			let r = Number(n[1]), i = this.channels.get(r);
			i || this.channels.set(r, i = new dt(this, r)), i.members = e.get(r) ?? [], this.cfg.macs[t] && (i.mac = this.cfg.macs[t]), i.refresh(), this.mirrorMembers(i);
		}
		this.scheduleChannels();
	}
	scheduleChannels(e = 10) {
		!this.channelTimer && this.channels.size && this.powered && this.net && (this.channelTimer = this.schedule(e, () => {
			this.channelTimer = void 0, this.refreshChannels();
			for (let e of this.channels.values()) e.hello();
			this.scheduleChannels(it);
		}));
	}
	mirrorMembers(e) {
		for (let t of e.states) t.port.stpState = t.state === "P" ? this.portCfg(e).routed ? "forwarding" : e.stpState : t.state === "s" || t.state === "H" ? "blocking" : "disabled";
	}
	refreshChannels() {
		let e = !1;
		for (let t of this.channels.values()) t.refresh() && (e = !0), this.mirrorMembers(t);
		e && this.net && this.powered && (this.recomputeStp(), this.routing.linkChanged());
	}
	opMode(t) {
		let n = this.portCfg(t);
		if (this.layer3 && n.routed) return "routed";
		if (n.mode === "dynamic") {
			let n = t.peer, r = n && e.fabricFor(n);
			return n && r && r.portCfg(n).mode === "trunk" ? "trunk" : "access";
		}
		return n.mode;
	}
	trunkNative(e) {
		return this.opMode(e) === "trunk" ? this.portCfg(e).nativeVlan : void 0;
	}
	vlanAllowed(e, t) {
		let n = this.portCfg(e);
		return t in this.cfg.vlans ? n.allowed === "all" || n.allowed.includes(t) : !1;
	}
	portVlans(e) {
		let t = this.opMode(e);
		if (t === "routed") return [];
		let n = this.portCfg(e);
		return t === "access" ? [n.accessVlan, ...n.voiceVlan ? [n.voiceVlan] : []] : Object.keys(this.cfg.vlans).map(Number).filter((t) => this.vlanAllowed(e, t));
	}
	portPhysicallyUp(e) {
		if (e.media === "console") return !0;
		let t = this.portCfg(e);
		return !t.shutdown && !t.errDisabled;
	}
	applyConfig() {
		this.hostname = this.cfg.hostname, this.autoMdix = this.cfg.autoMdix ?? !1;
		for (let e of this.ports) {
			if (e.media === "console") continue;
			e.name.startsWith("GigabitEthernet") && this.cfg.fastEthernetPorts?.includes(e.name) && (e.speed = 100), this.layer3 && e.name.startsWith("GigabitEthernet1/1/") && (e.media = this.cfg.copperUplinks?.includes(e.name) ? "copper" : "fiber");
			let t = this.portCfg(e);
			e.adminUp = !t.shutdown, e.description = t.description, e.speedSetting = t.speed === "auto" ? "auto" : Number(t.speed), e.duplexSetting = t.duplex, e.autoMdix = t.autoMdix, e.mtu = this.cfg.mtu ?? 1500, this.cfg.macs[e.name] && (e.mac = this.cfg.macs[e.name]);
		}
		this.dhcpServer.pools = this.cfg.dhcpPools, this.dhcpServer.excluded = this.cfg.dhcpExcluded, this.dhcpServer.enabled = this.layer3 && this.cfg.serviceDhcp !== !1, this.configureChannels(), this.snooping.configure(this), this.stack.forwarding = this.layer3 && this.cfg.ipRouting, this.stack.defaultGateway = !this.stack.forwarding && this.cfg.defaultGateway && r(this.cfg.defaultGateway) ? this.cfg.defaultGateway : void 0, this.stack.staticRoutes = this.layer3 ? this.cfg.routes : [], this.routing.apply();
	}
	sviBaseMac(e) {
		let t = this.sviMacs.get(e);
		if (!t) {
			let n = this.ports[0].mac.split(":");
			n[5] = (parseInt(n[5], 16) + 64 + e & 255).toString(16).padStart(2, "0"), n[4] = (parseInt(n[4], 16) + 128 & 255).toString(16).padStart(2, "0"), t = n.join(":"), this.sviMacs.set(e, t);
		}
		return t;
	}
	sviUp(e) {
		let t = this.cfg.svis[e];
		return !t || t.shutdown || !(e in this.cfg.vlans) ? !1 : this.forwardingPorts().some((t) => t.media !== "console" && t.isUp && this.stpStateFor(t, e) === "forwarding" && this.portVlans(t).includes(e));
	}
	l3Interfaces() {
		let e = [];
		for (let [t] of Object.entries(this.cfg.svis)) {
			let n = Number(t), i = this.sviIfs.get(n);
			if (!i) {
				let e = this;
				i = {
					name: `Vlan${n}`,
					get ip() {
						let t = e.cfg.svis[n];
						return t && r(t.ip) ? t.ip : void 0;
					},
					get mask() {
						let t = e.cfg.svis[n];
						return t && c(t.mask) ? t.mask : void 0;
					},
					get mac() {
						return e.cfg.svis[n]?.mac ?? e.sviBaseMac(n);
					},
					isUp: () => this.sviUp(n),
					output: (e) => this.sviOutput(n, e)
				}, this.sviIfs.set(n, i);
			}
			e.push(i);
		}
		if (this.layer3) for (let t of this.forwardingPorts()) {
			if (!this.cfg.ports[t.name]?.routed) continue;
			let n = this.routedIfs.get(t.name);
			if (!n) {
				let e = this;
				n = {
					name: t.name,
					get ip() {
						let n = e.cfg.ports[t.name];
						return n && r(n.ip) ? n.ip : void 0;
					},
					get mask() {
						let n = e.cfg.ports[t.name];
						return n && c(n.mask) ? n.mask : void 0;
					},
					get mac() {
						return t.mac;
					},
					isUp: () => t.isUp && !!e.cfg.ports[t.name]?.routed,
					output: (e) => this.send(t, e)
				}, this.routedIfs.set(t.name, n);
			}
			e.push(n);
		}
		return e;
	}
	mgmtIp() {
		for (let e of this.l3Interfaces()) if (e.ip && e.isUp()) return e.ip;
	}
	receive(e, t) {
		if (e.media === "console") return;
		let n = this.portCfg(e).channelGroup;
		if (t.payload.kind === "channel") {
			n && this.channels.get(n)?.receiveControl(e, t.payload);
			return;
		}
		if (n && t.dst !== "01:80:c2:00:00:0e") {
			let r = this.channels.get(n);
			if (!r || !r.active.includes(e)) {
				this.drop(t, "EtherChannel member is suspended");
				return;
			}
			r.stats.inPackets++, r.stats.inBytes += T(t), t.dst === "ff:ff:ff:ff:ff:ff" && r.stats.inBroadcasts++, e = r;
		}
		if (t.dst === "01:80:c2:00:00:00") {
			t.payload.kind === "bpdu" && this.handleBpdu(e, t.payload, t.vlan);
			return;
		}
		if (t.dst === "01:80:c2:00:00:0e") {
			this.handleLldp(e, t);
			return;
		}
		let r = this.opMode(e);
		if (r === "routed") {
			let n = this.routedIfs.get(e.name);
			n && this.stack.receive(n, t);
			return;
		}
		let i = this.portCfg(e), a;
		if (r === "access") {
			if (t.vlan !== void 0 && t.vlan !== i.voiceVlan) {
				this.drop(t, "Tagged frame received on access port");
				return;
			}
			a = t.vlan ?? i.accessVlan;
		} else if (a = t.vlan ?? i.nativeVlan, !this.vlanAllowed(e, a)) {
			this.drop(t, `VLAN ${a} not allowed on trunk ${e.short}`);
			return;
		}
		if (!(a in this.cfg.vlans)) {
			this.drop(t, `VLAN ${a} does not exist`);
			return;
		}
		let o = this.stpStateFor(e, a);
		if (o !== "forwarding" && o !== "learning") {
			this.drop(t, `Port ${e.short} is in spanning-tree ${o} state`);
			return;
		}
		if (!this.checkSecurity(e, t.src)) {
			this.drop(t, `Port security violation on ${e.short}`);
			return;
		}
		if (!Le(t.src)) {
			let n = `${a}|${t.src}`, r = this.macTable.get(n);
			r && r.type !== "dynamic" || this.macTable.set(n, {
				port: e,
				time: this.net?.time ?? 0,
				type: "dynamic"
			});
		}
		if (o === "learning") return;
		let s = this.snooping.inspect(a, e.name, !!i.dhcpSnoopingTrust, t, this.net?.time ?? 0);
		if (s) return this.drop(t, s);
		let c = t.vlan === void 0 ? t : {
			...t,
			vlan: void 0
		}, l = this.cfg.svis[a] && this.sviIfs.get(a), u = this.embedded ?? this;
		l && (t.dst === l.mac || u.standby.accepts(l, t.dst) || this.ports.some((e) => e.mac === t.dst)) ? l.isUp() && u.stack.receive(l, {
			...c,
			dst: l.mac
		}) : (Le(t.dst) && l && l.isUp() && u.stack.receive(l, c), this.forwardInVlan(a, c, e));
	}
	forwardInVlan(e, t, n) {
		let r = this.net?.time ?? 0;
		if (!Le(t.dst)) {
			let i = this.macTable.get(`${e}|${t.dst}`);
			if (i && (i.type !== "dynamic" || r - i.time < this.cfg.macAging * 1e3)) {
				if (i.port === n) {
					this.drop(t, "Destination is on the ingress port (filtered)");
					return;
				}
				this.egress(i.port, e, t);
				return;
			}
		}
		for (let r of this.forwardingPorts()) r !== n && r.media !== "console" && r.isUp && this.portVlans(r).includes(e) && this.egress(r, e, t);
	}
	egress(e, t, n) {
		if (this.stpStateFor(e, t) !== "forwarding") return;
		let r = this.opMode(e);
		if (r === "routed") return;
		let i = this.portCfg(e);
		if (r === "access") return t === i.voiceVlan ? this.send(e, {
			...n,
			vlan: t
		}) : t === i.accessVlan ? this.send(e, n.vlan === void 0 ? n : {
			...n,
			vlan: void 0
		}) : void 0;
		this.vlanAllowed(e, t) && this.send(e, t === i.nativeVlan ? {
			...n,
			vlan: void 0
		} : {
			...n,
			vlan: t
		});
	}
	sviOutput(e, t) {
		this.snooping.inspect(e, "Vlan" + e, !0, t, this.net?.time ?? 0), this.forwardInVlan(e, t);
	}
	checkSecurity(e, t) {
		let n = this.portCfg(e), r = n.security;
		return !r.enabled || this.opMode(e) !== "access" || r.macs.includes(t) ? !0 : r.macs.length < r.max ? (r.macs.push(t), !0) : (r.violation === "shutdown" && (n.errDisabled = "psecure-violation", this.log(`%PM-4-ERR_DISABLE: psecure-violation error detected on ${e.name}, putting ${e.name} in err-disable state`), this.log(`%PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address ${y(t)} on port ${e.name}.`), e.link && this.net?.linkChanged(e.link)), !1);
	}
	bridgeId(e = 0) {
		let t = this.cfg.stp;
		return `${(t.vlanPriorities?.[e] ?? t.priority) + (e || 1)}.${y(t.bridgeMac ?? this.ports[0].mac)}`;
	}
	bidKey(e) {
		let [t, n] = e.split(".", 2).length === 2 ? [e.split(".")[0], e.slice(e.indexOf(".") + 1)] : ["0", e];
		return t.padStart(6, "0") + n;
	}
	portCost(e) {
		let t = this.portCfg(e);
		return t.stpCost ? t.stpCost : e.speed >= 1e3 ? 4 : e.speed >= 100 ? 19 : 100;
	}
	interSwitch(t) {
		let n = t.peer?.device;
		return !!t.peer && !!e.fabricFor(t.peer) || n?.kind === "hub";
	}
	instances() {
		return [0, ...Object.keys(this.cfg.stp.vlanPriorities ?? {}).map(Number).filter((e) => e > 0 && e <= 4094 && e in this.cfg.vlans).slice(0, 64)];
	}
	stpStateFor(e, t) {
		return this.cfg.stp.vlanPriorities?.[t] === void 0 || !this.interSwitch(e) ? e.stpState : this.vlanTrees.get(t)?.get(e)?.state ?? "disabled";
	}
	carries(e, t) {
		return this.opMode(e) === "trunk" ? this.vlanAllowed(e, t) : this.portCfg(e).accessVlan === t;
	}
	stpPorts(e = 0) {
		return this.forwardingPorts().filter((t) => t.media !== "console" && this.opMode(t) !== "routed" && (!e || this.interSwitch(t) && this.carries(t, e)));
	}
	cmpVec(e, t) {
		let n = this.bidKey(e.rootId), r = this.bidKey(t.rootId);
		if (n !== r) return n < r ? -1 : 1;
		if (e.rootCost !== t.rootCost) return e.rootCost - t.rootCost;
		let i = this.bidKey(e.bridgeId), a = this.bidKey(t.bridgeId);
		return i === a ? e.portId - t.portId : i < a ? -1 : 1;
	}
	rootInfo(e = 0) {
		let t = this.net?.time ?? 0, n = e ? this.vlanTrees.get(e) : this.stp, r = this.bridgeId(e), i = {
			rootId: r,
			rootCost: 0,
			bridgeId: r,
			portId: 0
		}, a;
		for (let o of this.stpPorts(e)) {
			let e = n?.get(o), s = e?.best;
			if (!e || !s || !o.isUp || t - s.age > this.maxAge) continue;
			let c = {
				rootId: s.rootId,
				rootCost: s.rootCost + this.portCost(o),
				bridgeId: s.bridgeId,
				portId: s.portId
			};
			this.cmpVec(c, i) < 0 && this.bidKey(s.rootId) < this.bidKey(r) ? (i = c, a = o) : a && this.cmpVec(c, i) === 0 && e.id < n.get(a).id && (a = o);
		}
		return {
			rootId: i.rootId,
			rootCost: a ? i.rootCost : 0,
			rootPort: a
		};
	}
	recomputeStp(e) {
		if (e === void 0) {
			for (let e of this.instances()) this.recomputeStp(e);
			return;
		}
		if (!this.cfg.stp.enabled) {
			for (let t of this.stpPorts(e)) {
				this.setStpState(t, t.isUp ? "forwarding" : "disabled", e);
				let n = this.stpInfo(t, e);
				n.role = t.isUp ? "designated" : "disabled";
			}
			return;
		}
		let t = this.net?.time ?? 0, { rootId: n, rootCost: r, rootPort: i } = this.rootInfo(e), a = this.bridgeId(e);
		for (let o of this.stpPorts(e)) {
			let s = this.stpInfo(o, e);
			if (!o.isUp) {
				s.role = "disabled", s.timer?.cancel(), s.best = void 0, this.setStpState(o, "disabled", e);
				continue;
			}
			let c;
			if (o === i) c = "root";
			else {
				let e = s.best && t - s.best.age <= this.maxAge ? s.best : void 0, i = {
					rootId: n,
					rootCost: r,
					bridgeId: a,
					portId: s.id
				};
				c = !e || this.cmpVec(i, e) < 0 ? "designated" : "alternate";
			}
			let l = s.role;
			s.role = c, c === "alternate" ? this.setStpState(o, "blocking", e) : l === c && this.stpStateFor(o, e) !== "disabled" && this.stpStateFor(o, e) !== "blocking" || this.stpStateFor(o, e) === "forwarding" && l !== "alternate" && l !== "disabled" || this.beginTransition(o, e);
		}
	}
	stpInfo(e, t) {
		t && !this.vlanTrees.has(t) && this.vlanTrees.set(t, /* @__PURE__ */ new Map());
		let n = t ? this.vlanTrees.get(t) : this.stp, r = n.get(e);
		return r || (r = {
			role: "disabled",
			id: 32768 + this.portNumber(e)
		}, n.set(e, r)), r;
	}
	beginTransition(e, t) {
		let n = this.stpInfo(e, t);
		if (n.timer?.cancel(), this.portCfg(e).portfast && this.opMode(e) === "access") {
			this.setStpState(e, "forwarding", t);
			return;
		}
		let r = this.cfg.stp.mode === "rapid-pvst" ? Math.min(this.forwardDelay, 1500) : this.forwardDelay;
		this.setStpState(e, "listening", t), n.timer = this.schedule(r, () => {
			n.role !== "alternate" && e.isUp && (this.setStpState(e, "learning", t), n.timer = this.schedule(r, () => {
				n.role !== "alternate" && e.isUp && this.setStpState(e, "forwarding", t);
			}));
		});
	}
	setStpState(e, t, n) {
		let r = this.stpStateFor(e, n);
		if (r === t) return;
		let i = r === "forwarding";
		if (n ? this.stpInfo(e, n).state = t : (e.stpState = t, e instanceof dt && this.mirrorMembers(e)), i && t !== "forwarding") for (let [t, r] of this.macTable) r.port === e && r.type === "dynamic" && (!n || t.startsWith(n + "|")) && this.macTable.delete(t);
		e.link && this.net?.emit({
			type: "link",
			link: e.link
		});
	}
	sendBpdus(e) {
		if (!this.cfg.stp.enabled) return;
		if (e === void 0) {
			for (let e of this.instances()) this.sendBpdus(e);
			return;
		}
		let { rootId: t, rootCost: n } = this.rootInfo(e);
		for (let r of this.stpPorts(e)) {
			if (!r.isUp) continue;
			let i = this.stpInfo(r, e);
			if (i.role !== "designated") continue;
			let a = {
				kind: "bpdu",
				rootId: t,
				rootCost: n,
				bridgeId: this.bridgeId(e),
				portId: i.id
			};
			this.send(r, {
				uid: E(),
				src: r.mac,
				dst: Pe,
				type: "stp",
				payload: a,
				vlan: e || void 0
			});
		}
	}
	handleBpdu(e, t, n = 0) {
		if (!this.cfg.stp.enabled || this.opMode(e) === "routed" || n && (this.cfg.stp.vlanPriorities?.[n] === void 0 || !this.carries(e, n))) return;
		let r = this.portCfg(e);
		if (r.bpduguard && r.portfast) {
			r.errDisabled = "bpduguard", this.log(`%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ${e.name} with BPDU Guard enabled. Disabling port.`), this.log(`%PM-4-ERR_DISABLE: bpduguard error detected on ${e.name}, putting ${e.name} in err-disable state`), e.link && this.net?.linkChanged(e.link);
			return;
		}
		let i = this.stpInfo(e, n), a = this.rootInfo(n).rootId;
		i.best = {
			...t,
			age: this.net?.time ?? 0
		}, this.recomputeStp(n);
		let o = this.rootInfo(n);
		(o.rootId !== a || o.rootPort === e) && o.rootId !== a && this.sendBpdus(n);
	}
	start() {
		this.embedded || super.start(), this.refreshChannels(), this.scheduleChannels();
		for (let e of this.stpPorts()) {
			let t = this.stpInfo(e, 0);
			t.role = "disabled", e.stpState = "disabled";
		}
		this.recomputeStp(), this.every(this.helloTime, () => {
			this.recomputeStp(), this.sendBpdus();
		}), this.embedded || (this.routing.start(), this.standby.start());
	}
	stop() {
		super.stop(), this.macTable.clear(), this.channelTimer?.cancel(), this.channelTimer = void 0;
		for (let e of this.vlanTrees.values()) for (let t of e.values()) t.timer?.cancel();
		this.vlanTrees.clear();
		for (let e of this.channels.values()) e.reset();
		for (let e of this.stp.values()) e.timer?.cancel(), e.best = void 0;
		this.stack.reset(), this.standby.stop(), this.dhcpServer.reset(), this.snooping.reset(), this.routing.stop();
	}
	onLinkChange(e) {
		if (this.embedded || super.onLinkChange(e), e.media !== "console") {
			if (this.portCfg(e).channelGroup && this.refreshChannels(), !e.isUp) {
				this.snooping.forgetPort(e.name);
				for (let [t, n] of this.macTable) n.port === e && n.type === "dynamic" && this.macTable.delete(t);
				for (let t of [this.stp, ...this.vlanTrees.values()]) {
					let n = t.get(e);
					n && (n.best = void 0, n.timer?.cancel(), n.role = "disabled", n.state = "disabled");
				}
			}
			this.net && (this.recomputeStp(), e.isUp && this.schedule(5, () => this.sendBpdus())), this.routing.linkChanged();
		}
	}
	serializeRunning() {
		let e = {};
		for (let t of this.ports) e[t.name] = t.mac;
		for (let t of this.channels.values()) e[t.name] = t.mac;
		return structuredClone({
			...this.cfg,
			hostname: this.hostname,
			ios: this.ios,
			macs: e
		});
	}
	loadRunning(e) {
		this.snooping.reset();
		for (let e of this.channels.values()) e.reset();
		let t = this.defaultConfig(), n = e;
		this.cfg = {
			...t,
			...structuredClone(n),
			ports: { ...t.ports },
			routing: {
				...t.routing,
				...n.routing ?? {}
			}
		};
		for (let [e, t] of Object.entries(n.ports ?? {})) this.cfg.ports[e] = {
			...mt(),
			...t,
			security: {
				...mt().security,
				...t.security ?? {}
			}
		};
		if (n.ios && (this.ios = {
			...Fe(),
			...structuredClone(n.ios)
		}), n.macs) for (let e of this.ports) n.macs[e.name] && (e.mac = n.macs[e.name]);
		this.sviMacs.clear(), this.sviIfs.clear(), this.routedIfs.clear(), this.applyConfig();
	}
	factoryReset() {
		this.snooping.reset(), this.cfg = {
			...this.defaultConfig(),
			copperUplinks: this.cfg.copperUplinks,
			fastEthernetPorts: this.cfg.fastEthernetPorts
		}, this.ios = Fe(), this.hostname = (this.layer3, "Switch"), this.cfg.hostname = this.hostname, this.sviIfs.clear(), this.routedIfs.clear(), this.applyConfig();
	}
	macTableEntries() {
		let e = this.net?.time ?? 0, t = [];
		for (let [n, r] of this.macTable) {
			if (r.type === "dynamic" && e - r.time >= this.cfg.macAging * 1e3) continue;
			let [i, a] = n.split("|");
			t.push({
				vlan: Number(i),
				mac: a,
				type: r.type.toUpperCase(),
				port: r.port.short
			});
		}
		return t.sort((e, t) => e.vlan - t.vlan || e.port.localeCompare(t.port, void 0, { numeric: !0 }));
	}
	clearMacTable() {
		for (let [e, t] of this.macTable) t.type === "dynamic" && this.macTable.delete(e);
	}
	clearErrDisable(e) {
		let t = this.portCfg(e);
		t.errDisabled && (t.errDisabled = void 0, t.security.enabled && !t.security.sticky && (t.security.macs = []));
	}
}, gt = class extends ce {
	kind = "hub";
	model = "Hub 8";
	mdi = "mdix";
	collisions = 0;
	busyUntil = 0;
	constructor(e, t) {
		super(e, t);
		for (let e = 0; e < 8; e++) {
			let t = new N(this, `Port${e}`, `P${e}`, "copper", 10);
			t.halfOnly = !0, t.mtu = 65535, this.ports.push(t);
		}
	}
	receive(e, t) {
		let n = this.net?.time ?? 0;
		if (n < this.busyUntil) this.collisions++, e.stats.collisions++, e.peer && e.peer.stats.collisions++, this.schedule(.05 + Math.random() * .4, () => this.receive(e, t));
		else {
			this.busyUntil = n + T(t) * 8 / 1e4;
			for (let n of this.ports) n !== e && n.isUp && this.send(n, t);
		}
	}
	serialize() {
		return {
			hostname: this.hostname,
			macs: this.ports.map((e) => e.mac)
		};
	}
	load(e) {
		typeof e.hostname == "string" && (this.hostname = e.hostname);
	}
};
// src/engine/devices/router.ts
function _t() {
	return {
		shutdown: !0,
		description: "",
		helpers: []
	};
}
var vt = {
	router: {
		model: "Router R3G",
		eth: [
			"GigabitEthernet0/0",
			"GigabitEthernet0/1",
			"GigabitEthernet0/2"
		],
		serial: ["Serial0/0/0", "Serial0/0/1"],
		speed: 1e3
	},
	isr: {
		model: "Branch Router 4G",
		eth: [
			"GigabitEthernet0/0/0",
			"GigabitEthernet0/0/1",
			"GigabitEthernet0/0/2",
			"GigabitEthernet0/0/3"
		],
		serial: ["Serial0/1/0", "Serial0/1/1"],
		speed: 1e3
	}
};
function yt(e) {
	return e.replace(/^GigabitEthernet/i, "Gi").replace(/^FastEthernet/i, "Fa").replace(/^Ethernet/i, "Eth").replace(/^Serial/i, "Se").replace(/^Loopback/i, "Lo").replace(/^Vlan/i, "Vlan").replace(/^Tunnel/i, "Tu");
}
var L = class e extends Ie {
	kind = "router";
	model;
	capabilities = "R";
	variant;
	cfg;
	stack;
	routing;
	standby;
	dhcpServer;
	acl;
	natTable = [];
	natPortNext = 1024;
	fabric;
	installModule(e) {
		if (this.fabric || !e.length || e.length > 32 || new Set(e).size !== e.length || e.some((e) => !/^FastEthernet[0-9]{1,2}\/(?:[0-9]|1[0-5])$/.test(e) || this.port(e))) return !1;
		let t = e.map((e) => {
			let t = new N(this, e, yt(e), "copper", 100);
			return t.mdi = "mdix", this.ports.push(t), this.ifCfg(e).shutdown = !1, t;
		});
		return this.fabric = new I(this.id, this.hostname, !1, 0, {
			ports: t,
			stack: this.stack,
			standby: this.standby
		}), this.fabric.net = this.net, this.fabric.powered = this.powered, this.ifCfg("Vlan1"), this.applyConfig(), this.powered && this.net && this.fabric.start(), !0;
	}
	trunkNative(e) {
		return this.fabric?.port(e.name) ? this.fabric.trunkNative(e) : void 0;
	}
	applyModule() {
		let e = this.fabric;
		if (e) {
			e.cfg.hostname = this.hostname, e.cfg.svis = {};
			for (let [t, n] of Object.entries(this.cfg.interfaces)) /^Vlan\d+$/.test(t) && (e.cfg.svis[Number(t.slice(4))] = n);
			for (let t of e.ports) {
				let n = this.ifCfg(t.name), r = e.portCfg(t);
				r.shutdown = n.shutdown, r.description = n.description, r.speed = n.speed ? String(n.speed) : "auto", r.duplex = n.duplex ?? "auto", e.cfg.macs[t.name] = t.mac;
			}
			e.applyConfig(), e.l3Interfaces();
		}
	}
	ifCache = /* @__PURE__ */ new Map();
	constructor(e, t, n = "router") {
		super(e, t), this.variant = n;
		let a = vt[n];
		this.model = a.model;
		for (let e of a.eth) this.ports.push(new N(this, e, yt(e), "copper", a.speed));
		for (let e of a.serial) this.ports.push(new N(this, e, yt(e), "serial", 1.544));
		this.ports.push(new N(this, "Console", "Con0", "console", 0)), this.cfg = this.defaultConfig(), this.stack = new de(this, !0, () => this.l3Interfaces()), this.stack.dropOnArpMiss = !0, this.routing = new qe(this, this.stack, () => this.cfg.routing), this.routing.ospfSettings = (e) => this.cfg.interfaces[e], this.routing.speedOf = (e) => this.ifSpeed(e), this.dhcpServer = new pe(this.stack), this.standby = new je(this.stack, () => this.cfg.standby ?? {}), this.acl = new et(() => this.cfg.acls), this.stack.hooks.filter = (e, t, n) => {
			let r = this.cfg.interfaces[t.name], i = e === "in" ? r?.aclIn : r?.aclOut;
			return !i || this.acl.permits(i, n);
		}, this.stack.hooks.onBroadcast = (e, t) => {
			let n = this.cfg.interfaces[e.name]?.helpers ?? [];
			this.cfg.serviceDhcp !== !1 && n.length && me(this.stack, e, t, n);
		}, this.stack.hooks.onConflict = (e, t, n) => this.log(`%IP-4-DUPADDR: Duplicate address ${e} on ${n.name}, sourced by ${y(t)}`), this.stack.hooks.answersArp = (e, t) => {
			if (this.cfg.interfaces[e.name]?.nat !== "outside") return !1;
			if (this.cfg.nat.statics.some((e) => e.global === t)) return !0;
			let n = i(t);
			return Object.values(this.cfg.nat.pools).some((e) => r(e.start) && r(e.end) && n >= i(e.start) && n <= i(e.end));
		}, this.stack.hooks.preRoute = (e, t) => this.natInbound(e, t), this.stack.hooks.postRoute = (e, t, n) => this.natOutbound(e, t, n), this.stack.udp.set(67, (e, t, n) => {
			t.data.kind === "dhcp" && (he(this.stack, t.data) || this.dhcpServer.handle(n, e, t.data));
		}), this.applyConfig();
	}
	addSerialPort(e) {
		return !/^Serial\d{1,3}(?:\/\d{1,3}){1,2}$/.test(e) || this.port(e) || this.ports.filter((e) => e.media === "serial").length >= 16 ? !1 : (this.ports.push(new N(this, e, yt(e), "serial", 1.544)), this.ifCfg(e), !0);
	}
	defaultConfig() {
		let e = {};
		for (let t of this.ports) t.media !== "console" && (e[t.name] = _t());
		return {
			hostname: this.hostname,
			ios: Fe(),
			interfaces: e,
			routes: [],
			routing: Re(),
			dhcpPools: [],
			dhcpExcluded: [],
			acls: {},
			nat: {
				statics: [],
				pools: {},
				rules: []
			},
			nameServers: [],
			hosts: {},
			ipRouting: !0
		};
	}
	ifCfg(e) {
		let t = this.cfg.interfaces[e];
		return t || (t = this.cfg.interfaces[e] = _t(), (/^loopback/i.test(e) || e.includes(".")) && (t.shutdown = !1)), t;
	}
	parentPort(e) {
		return this.port(e.split(".")[0]);
	}
	setInterfaceMac(e, t) {
		if (this.fabric && /^Vlan\d+$/.test(e)) {
			this.ifCfg(e).mac = t;
			return;
		}
		let n = this.parentPort(e);
		if (!n || this.fabric?.port(n.name) || n.media !== "copper" && n.media !== "fiber") throw Error("Invalid input detected: Ethernet interface required");
		let r = this.ifCfg(e);
		e.includes(".") ? r.mac = t : t ? (r.bia ??= n.mac, r.mac = t) : r.bia && (r.mac = r.bia, delete r.bia);
	}
	ifSpeed(e) {
		let t = this.cfg.interfaces[e];
		return t?.bandwidth ? t.bandwidth / 1e3 : /^loopback/i.test(e) ? 8e3 : this.parentPort(e)?.oper.speed ?? 100;
	}
	portPhysicallyUp(e) {
		return e.media === "console" || !this.ifCfg(e.name).shutdown;
	}
	serialProtocolUp(t) {
		let n = t.link;
		if (!n || !t.isUp) return !1;
		let r = n.other(t), i = n.a, a = i.device;
		if (a instanceof e && !a.ifCfg(i.name).clockRate) return !1;
		let o = (t) => t.device instanceof e ? t.device.ifCfg(t.name).encapsulation ?? "hdlc" : "hdlc";
		return o(t) === o(r);
	}
	isDce(e) {
		return !!e.link && e.link.a === e;
	}
	l3Interfaces() {
		let e = [];
		for (let t of Object.keys(this.cfg.interfaces)) {
			if (this.fabric?.port(t)) continue;
			if (/^Vlan\d+$/.test(t) && this.fabric) {
				let n = this.fabric.l3Interfaces().find((e) => e.name === t);
				n && e.push(n);
				continue;
			}
			let n = this.ifCache.get(t);
			if (!n) {
				if (n = this.makeIf(t), !n) continue;
				this.ifCache.set(t, n);
			}
			e.push(n);
		}
		return e;
	}
	makeIf(e) {
		let t = this, n = /^loopback/i.test(e), i = n ? void 0 : this.parentPort(e), a = /^Vlan\d+$/.test(e) && !this.fabric;
		if (!n && !i && !a) return;
		let o = e.includes("."), s = i?.media === "serial";
		return {
			name: e,
			get ip() {
				let n = t.cfg.interfaces[e];
				return n && r(n.ip) ? n.ip : void 0;
			},
			get mask() {
				let n = t.cfg.interfaces[e];
				return n && c(n.mask) ? n.mask : void 0;
			},
			get mac() {
				return t.cfg.interfaces[e]?.mac ?? i?.mac ?? "00:00:00:00:00:00";
			},
			get ospfCost() {
				return t.cfg.interfaces[e]?.ospfCost;
			},
			pointToPoint: s,
			isUp: () => {
				let r = t.cfg.interfaces[e];
				return !r || r.shutdown ? !1 : n ? !0 : a || !i.isUp || o && r.dot1q === void 0 ? !1 : !s || t.serialProtocolUp(i);
			},
			output: (r) => {
				if (n || !i) return;
				let a = t.cfg.interfaces[e];
				o && a?.dot1q !== void 0 && !a.native && (r = {
					...r,
					vlan: a.dot1q
				}), t.send(i, r);
			}
		};
	}
	applyConfig() {
		this.hostname = this.cfg.hostname;
		for (let e of this.ports) {
			if (e.media === "console") continue;
			e.name.startsWith("GigabitEthernet") && this.cfg.fastEthernetPorts?.includes(e.name) && (e.speed = 100);
			let t = this.ifCfg(e.name);
			e.adminUp = !t.shutdown, e.description = t.description, e.speedSetting = t.speed ?? "auto", e.duplexSetting = t.duplex ?? "auto", e.mtu = t.mtu ?? 1500, t.mac && (e.mac = t.mac);
		}
		for (let e of [...this.ifCache.keys()]) e in this.cfg.interfaces || this.ifCache.delete(e);
		this.applyModule(), this.stack.forwarding = this.cfg.ipRouting, this.stack.staticRoutes = this.cfg.routes, this.dhcpServer.enabled = this.cfg.serviceDhcp !== !1, this.dhcpServer.pools = this.cfg.dhcpPools, this.dhcpServer.excluded = this.cfg.dhcpExcluded, this.routing.apply();
	}
	mgmtIp() {
		for (let e of this.l3Interfaces()) if (e.ip && e.isUp() && !/^loopback/i.test(e.name)) return e.ip;
	}
	receive(e, t) {
		if (e.media === "console") return;
		if (t.dst === "01:80:c2:00:00:0e") {
			this.handleLldp(e, t);
			return;
		}
		if (this.fabric?.port(e.name)) {
			this.fabric.receive(e, t);
			return;
		}
		if (t.type === "stp") return;
		let n = e.name;
		if (t.vlan !== void 0) {
			let r = Object.entries(this.cfg.interfaces).find(([n, r]) => n.startsWith(e.name + ".") && r.dot1q === t.vlan);
			if (!r) {
				this.drop(t, `No subinterface for VLAN ${t.vlan}`);
				return;
			}
			n = r[0];
		} else {
			let t = Object.entries(this.cfg.interfaces).find(([t, n]) => t.startsWith(e.name + ".") && n.native);
			t && (n = t[0]);
		}
		let r = this.l3Interfaces().find((e) => e.name === n);
		if (!r || !r.isUp()) {
			this.drop(t, `Interface ${n} is down`);
			return;
		}
		let i = t.vlan === void 0 ? t : {
			...t,
			vlan: void 0
		};
		this.stack.receive(r, i);
	}
	natRole(e) {
		return e ? this.cfg.interfaces[e.name]?.nat : void 0;
	}
	l4(e) {
		let t = e.payload;
		return t.kind === "tcp" ? {
			proto: "tcp",
			port: t.srcPort,
			dport: t.dstPort
		} : t.kind === "udp" ? {
			proto: "udp",
			port: t.srcPort,
			dport: t.dstPort
		} : t.kind === "icmp" ? {
			proto: "icmp",
			port: t.ident,
			dport: t.ident
		} : { proto: "any" };
	}
	rewrite(e, t, n, r) {
		let i = e.payload, a = i;
		return r !== void 0 && (i.kind === "tcp" || i.kind === "udp" ? a = t === "src" ? {
			...i,
			srcPort: r
		} : {
			...i,
			dstPort: r
		} : i.kind === "icmp" && (a = {
			...i,
			ident: r
		})), {
			...e,
			[t]: n,
			payload: a
		};
	}
	natInbound(e, t) {
		if (this.natRole(e) !== "outside") return t;
		let { proto: n, dport: r } = this.l4(t);
		for (let e of this.natTable) if (!(e.static || e.insideGlobal !== t.dst) && (e.insideGlobalPort === void 0 || e.outside === t.src && (n === "icmp" || e.outsidePort === this.l4(t).port)) && (e.insideGlobalPort === void 0 || e.proto === n && e.insideGlobalPort === r)) return e.time = this.net?.time ?? 0, this.rewrite(t, "dst", e.insideLocal, e.insideGlobalPort === void 0 ? void 0 : e.insideLocalPort);
		for (let e of this.cfg.nat.statics) if (e.global === t.dst && (!e.proto || e.proto === n && e.globalPort === r)) return this.rewrite(t, "dst", e.inside, e.proto ? e.insidePort : void 0);
		return t;
	}
	natOutbound(e, t, n) {
		if (this.natRole(t) !== "outside" || e && this.natRole(e) !== "inside" || !e) return n;
		let r = this.net?.time ?? 0, { proto: i, port: a } = this.l4(n);
		for (let e of this.cfg.nat.statics) if (e.inside === n.src) {
			if (e.proto) {
				if (e.proto !== i || e.insidePort !== a) continue;
				return this.rewrite(n, "src", e.global, e.globalPort);
			}
			return this.touch({
				proto: "any",
				insideLocal: e.inside,
				insideGlobal: e.global,
				outside: n.dst,
				static: !0,
				time: r
			}), this.rewrite(n, "src", e.global);
		}
		for (let e of this.natTable) if (!(e.static || e.insideLocal !== n.src)) {
			if (e.insideLocalPort !== void 0) {
				if (e.proto !== i || e.insideLocalPort !== a || e.outside !== n.dst || i !== "icmp" && e.outsidePort !== this.l4(n).dport) continue;
				return e.time = r, this.rewrite(n, "src", e.insideGlobal, e.insideGlobalPort);
			}
			return e.time = r, this.rewrite(n, "src", e.insideGlobal);
		}
		for (let e of this.cfg.nat.rules) {
			if (!this.acl.matches(e.acl, n)) continue;
			let t;
			if (e.iface) {
				let n = this.stack.ifByName(e.iface);
				if (!n?.isUp()) return null;
				t = n.ip;
			} else e.pool && (t = this.allocPoolAddress(e.pool, e.overload));
			if (!t || this.cfg.nat.statics.some((e) => !e.proto && e.global === t)) return null;
			if (e.overload && a !== void 0) {
				let e = this.allocNatPort(t, i, a);
				return e === void 0 ? null : (this.natTable.push({
					proto: i,
					insideLocal: n.src,
					insideLocalPort: a,
					insideGlobal: t,
					insideGlobalPort: e,
					outside: n.dst,
					outsidePort: this.l4(n).dport,
					static: !1,
					time: r
				}), this.rewrite(n, "src", t, e));
			}
			return this.natTable.some((e) => e.insideGlobal === t) ? null : (this.natTable.push({
				proto: "any",
				insideLocal: n.src,
				insideGlobal: t,
				outside: n.dst,
				static: !1,
				time: r
			}), this.rewrite(n, "src", t));
		}
		return n;
	}
	touch(e) {
		this.natTable.some((t) => t.static && t.insideLocal === e.insideLocal) || this.natTable.push(e);
	}
	allocNatPort(e, t, n) {
		let r = (n) => this.cfg.nat.statics.some((r) => r.global === e && r.proto === t && r.globalPort === n) || this.natTable.some((r) => r.insideGlobal === e && r.proto === t && r.insideGlobalPort === n);
		if (!r(n)) return n;
		for (let e = 0; e < 64e3; e++) if (this.natPortNext = this.natPortNext >= 65e3 ? 1024 : this.natPortNext + 1, !r(this.natPortNext)) return this.natPortNext;
	}
	allocPoolAddress(e, t) {
		let n = this.cfg.nat.pools[e];
		if (!n) return;
		let r = i(n.start), o = i(n.end), s = new Set(this.cfg.nat.statics.filter((e) => !t || !e.proto).map((e) => e.global));
		for (let e of this.natTable) t && e.insideGlobalPort !== void 0 || s.add(e.insideGlobal);
		for (let e = r; e <= o && e <= r + s.size; e++) {
			let t = a(e);
			if (!s.has(t)) return t;
		}
	}
	clearNat() {
		this.natTable = this.natTable.filter((e) => e.static);
	}
	start() {
		super.start(), this.fabric && (this.fabric.net = this.net, this.fabric.powered = !0, this.fabric.start()), this.routing.start(), this.standby.start(), this.every(1e4, () => {
			let e = this.net?.time ?? 0;
			this.natTable = this.natTable.filter((t) => t.static || e - t.time < (t.insideLocalPort === void 0 ? 864e5 : 6e4));
		});
	}
	stop() {
		super.stop(), this.fabric && (this.fabric.powered = !1, this.fabric.stop()), this.stack.reset(), this.standby.stop(), this.dhcpServer.reset(), this.routing.stop(), this.natTable = [];
	}
	onLinkChange(e) {
		super.onLinkChange(e), this.fabric?.port(e.name) && this.fabric.onLinkChange(e), e.media !== "console" && (e.isUp && this.schedule(5, () => {
			for (let t of this.l3Interfaces()) t.name.split(".")[0] === e.name && t.isUp() && this.stack.gratuitousArp(t);
		}), this.routing.linkChanged());
	}
	serializeRunning() {
		let e = structuredClone({
			...this.cfg,
			hostname: this.hostname,
			ios: this.ios
		});
		for (let t of this.ports) t.media !== "console" && (e.interfaces[t.name] = {
			...e.interfaces[t.name],
			mac: t.mac
		});
		return this.fabric && (e.etherSwitch = this.fabric.serializeRunning()), e;
	}
	loadRunning(e) {
		let t = structuredClone(e);
		t.etherSwitch && (this.fabric || this.installModule(Object.keys(t.etherSwitch.ports)), this.fabric?.loadRunning(t.etherSwitch), delete t.etherSwitch);
		for (let [e, n] of Object.entries(t.interfaces ?? {})) e.startsWith("Serial") && n?.mac && this.addSerialPort(e);
		let n = this.defaultConfig();
		this.cfg = {
			...n,
			...t,
			interfaces: { ...n.interfaces },
			nat: {
				...n.nat,
				...t.nat ?? {}
			},
			routing: {
				...n.routing,
				...t.routing ?? {}
			}
		};
		for (let [e, n] of Object.entries(t.interfaces ?? {})) this.cfg.interfaces[e] = {
			..._t(),
			...n
		};
		t.ios && (this.ios = {
			...Fe(),
			...t.ios
		}), this.ifCache.clear(), this.applyConfig();
	}
	factoryReset() {
		this.fabric?.factoryReset();
		let e = new Map(this.ports.map((e) => [e.name, this.cfg.interfaces[e.name]?.bia ?? e.mac]));
		this.cfg = {
			...this.defaultConfig(),
			fastEthernetPorts: this.cfg.fastEthernetPorts
		}, this.ios = Fe(), this.hostname = "Router", this.cfg.hostname = "Router";
		for (let [t, n] of e) this.cfg.interfaces[t] && (this.cfg.interfaces[t].mac = n);
		this.ifCache.clear(), this.applyConfig();
	}
}, bt = {
	ip: "A.B.C.D",
	mask: "A.B.C.D",
	num: "<num>",
	word: "WORD",
	line: "LINE",
	if: "Interface",
	vlans: "WORD",
	mac: "H.H.H",
	hex: "<hex>"
};
function xt(e, t = {}) {
	let n = [];
	for (let r of e.trim().split(/\s+/)) if (r.startsWith("{")) {
		let e = r.slice(1, -1).split("|");
		n.push({
			lit: e,
			help: t[e[0]]
		});
	} else if (r.startsWith("<")) {
		let [e, i, a] = r.slice(1, -1).split(":"), o = {
			param: i ?? "word",
			name: e,
			help: t[e]
		};
		if (a) {
			let [e, t] = a.split("-").map(Number);
			o.min = e, o.max = t;
		}
		n.push(o);
	} else n.push({
		lit: [r.toLowerCase()],
		help: t[r.toLowerCase()]
	});
	return n;
}
var St = [
	"gigabitethernet",
	"fastethernet",
	"ethernet",
	"serial",
	"loopback",
	"vlan",
	"port-channel",
	"tunnel"
];
function Ct(e) {
	let t = e.trim().match(/^([a-zA-Z-]+)\s*([\d/.:]+)$/);
	if (!t) return null;
	let n = t[1].toLowerCase(), r = St.filter((e) => e.startsWith(n)), i = {
		g: "gigabitethernet",
		gi: "gigabitethernet",
		f: "fastethernet",
		fa: "fastethernet",
		e: "ethernet",
		s: "serial",
		se: "serial",
		lo: "loopback",
		vl: "vlan",
		po: "port-channel",
		tu: "tunnel"
	}[n] ?? (r.length === 1 ? r[0] : void 0);
	return i ? {
		gigabitethernet: "GigabitEthernet",
		fastethernet: "FastEthernet",
		ethernet: "Ethernet",
		serial: "Serial",
		loopback: "Loopback",
		vlan: "Vlan",
		"port-channel": "Port-channel",
		tunnel: "Tunnel"
	}[i] + t[2] : null;
}
function wt(e, t) {
	switch (e.param) {
		case "ip":
		case "mask": return r(t);
		case "num": {
			if (!/^\d+$/.test(t)) return !1;
			let n = Number(t);
			return (e.min === void 0 || n >= e.min) && (e.max === void 0 || n <= e.max);
		}
		case "vlans": return /^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(t);
		case "mac": return /^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/i.test(t);
		case "hex": return /^(0x)?[0-9a-f]+$/i.test(t);
		default: return t.length > 0;
	}
}
function Tt(e, t, n) {
	let r = {
		full: [],
		incomplete: !1,
		failAt: 0,
		next: [],
		partial: [],
		canEnd: !1
	}, i = (e) => {
		if (e.lit) for (let t of e.lit) r.next.push({
			word: t,
			help: e.help ?? ""
		});
		else r.next.push({
			word: e.param === "num" && e.min !== void 0 ? `<${e.min}-${e.max}>` : bt[e.param],
			help: e.help ?? ""
		});
	};
	for (let a of t) {
		let t = [{
			args: {},
			pos: 0,
			ti: 0,
			exactLits: 0,
			litAt: /* @__PURE__ */ new Map()
		}];
		for (; t.length;) {
			let o = t.pop();
			if (o.pos === e.length) {
				o.ti === a.tokens.length ? (r.full.push({
					syntax: a,
					args: o.args,
					exact: o.exactLits,
					litAt: o.litAt,
					params: Object.keys(o.args).length
				}), r.canEnd = !0) : (r.incomplete = !0, (n || e.length === 0) && i(a.tokens[o.ti]));
				continue;
			}
			if (o.ti === a.tokens.length) {
				r.failAt = Math.max(r.failAt, o.pos);
				continue;
			}
			let s = a.tokens[o.ti], c = e[o.pos], l = o.pos === e.length - 1 && !n;
			if (s.lit) {
				let e = c.toLowerCase();
				for (let n of s.lit) {
					if (!n.startsWith(e)) continue;
					l && r.partial.push({
						word: n,
						help: s.help ?? "",
						lit: !0
					});
					let i = new Map(o.litAt);
					i.set(o.pos, n);
					let a = s.lit.length > 1 ? {
						...o.args,
						_lit: n
					} : o.args;
					t.push({
						args: a,
						pos: o.pos + 1,
						ti: o.ti + 1,
						exactLits: o.exactLits + +(n === e),
						litAt: i
					});
				}
				s.lit.some((t) => t.startsWith(e)) || (r.failAt = Math.max(r.failAt, o.pos));
			} else if (s.param === "line") t.push({
				args: {
					...o.args,
					[s.name]: e.slice(o.pos).join(" ")
				},
				pos: e.length,
				ti: o.ti + 1,
				exactLits: o.exactLits,
				litAt: o.litAt
			});
			else if (s.param === "if") {
				let n = Ct(c);
				if (n && t.push({
					args: {
						...o.args,
						[s.name]: n
					},
					pos: o.pos + 1,
					ti: o.ti + 1,
					exactLits: o.exactLits,
					litAt: o.litAt
				}), /^[a-zA-Z-]+$/.test(c)) {
					if (o.pos + 1 < e.length) {
						let n = Ct(c + e[o.pos + 1]);
						n ? t.push({
							args: {
								...o.args,
								[s.name]: n
							},
							pos: o.pos + 2,
							ti: o.ti + 1,
							exactLits: o.exactLits,
							litAt: o.litAt
						}) : r.failAt = Math.max(r.failAt, o.pos + 1);
					} else {
						let e = St.filter((e) => e.startsWith(c.toLowerCase()));
						if (e.length) {
							if (r.incomplete = !0, l) for (let t of e) r.partial.push({
								word: t,
								help: "Interface type"
							});
							else r.next.push({
								word: "<0-9>",
								help: "Interface number"
							});
						} else r.failAt = Math.max(r.failAt, o.pos);
					}
				} else n || (r.failAt = Math.max(r.failAt, o.pos));
			} else wt(s, c) ? (l && r.partial.push({
				word: bt[s.param],
				help: s.help ?? ""
			}), t.push({
				args: {
					...o.args,
					[s.name]: c
				},
				pos: o.pos + 1,
				ti: o.ti + 1,
				exactLits: o.exactLits,
				litAt: o.litAt
			})) : r.failAt = Math.max(r.failAt, o.pos);
		}
	}
	return r;
}
function R(e) {
	let t = [], n = /"([^"]*)"|(\S+)/g, r;
	for (; r = n.exec(e);) t.push(r[1] ?? r[2]);
	return t;
}
function Et(e) {
	let t = [];
	for (let n of e.split(",")) {
		let [e, r] = n.split("-").map(Number);
		if (r === void 0) t.push(e);
		else for (let n = e; n <= r && n - e < 4095; n++) t.push(n);
	}
	return t;
}
function z(e) {
	let t = [...new Set(e)].sort((e, t) => e - t), n = [];
	for (let e = 0; e < t.length; e++) {
		let r = e;
		for (; r + 1 < t.length && t[r + 1] === t[r] + 1;) r++;
		n.push(r > e ? `${t[e]}-${t[r]}` : `${t[e]}`), e = r;
	}
	return n.join(",");
}
// src/engine/cli/remote.ts
var Dt = class {
	stack;
	ip;
	proto;
	user;
	sid = Math.random().toString(36).slice(2);
	closed = !1;
	prompt = "";
	hidden = !1;
	constructor(e, t, n, r) {
		this.stack = e, this.ip = t, this.proto = n, this.user = r;
	}
	port() {
		return this.proto === "ssh" ? 22 : 23;
	}
	request(e, t) {
		this.stack.tcpRequest(this.ip, this.port(), JSON.stringify(e), (e) => {
			if (!e.ok) return t(null, e.error);
			try {
				let n = JSON.parse(e.data);
				this.prompt = n.prompt, this.hidden = n.hidden, n.closed && (this.closed = !0), t(n);
			} catch {
				t(null, "Protocol error");
			}
		}, 8e3);
	}
	open(e) {
		this.request({
			sid: this.sid,
			op: "open",
			proto: this.proto,
			user: this.user,
			from: this.stack.sourceFor(this.ip)
		}, e);
	}
	send(e, t) {
		this.request({
			sid: this.sid,
			op: "line",
			proto: this.proto,
			line: e
		}, t);
	}
	close() {
		this.closed || (this.closed = !0, this.request({
			sid: this.sid,
			op: "close",
			proto: this.proto
		}, () => {}));
	}
}, Ot = "dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87";
function kt(e, t = 2) {
	let n = t.toString().padStart(2, "0");
	for (let r = 0; r < e.length; r++) {
		let i = e.charCodeAt(r) ^ Ot.charCodeAt((t + r) % 53);
		n += i.toString(16).toUpperCase().padStart(2, "0");
	}
	return n;
}
function At(e) {
	if (!/^\d{2}([0-9A-Fa-f]{2})*$/.test(e)) return null;
	let t = Number(e.slice(0, 2)), n = "";
	for (let r = 2, i = 0; r < e.length; r += 2, i++) n += String.fromCharCode(parseInt(e.slice(r, r + 2), 16) ^ Ot.charCodeAt((t + i) % 53));
	return n;
}
var jt = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
function Mt(e, t) {
	let n = 0x811c9dc5 ^ t;
	for (let t = 0; t < e.length; t++) n ^= e.charCodeAt(t), n = Math.imul(n, 16777619) >>> 0;
	return n >>> 0;
}
function Nt(e) {
	let t = Array.from({ length: 4 }, (t, n) => jt[Mt(e, n * 31) % 64]).join(""), n = "";
	for (let r = 0; r < 22; r++) n += jt[Mt(t + e, r + 7) % 64];
	return `$1$${t}$${n}`;
}
// src/engine/cli/show.ts
var B = (e, t) => String(e).padEnd(t);
function Pt(e) {
	let t = (e.net?.time ?? 0) - e.bootTime, n = Math.floor(t / 1e3), r = Math.floor(n / 86400), i = Math.floor(n % 86400 / 3600), a = Math.floor(n % 3600 / 60), o = [];
	return r && o.push(`${r} day${r > 1 ? "s" : ""}`), i && o.push(`${i} hour${i > 1 ? "s" : ""}`), o.push(`${a} minute${a === 1 ? "" : "s"}`), !r && !i && !a ? `${n % 60} seconds` : o.join(", ");
}
function Ft(e) {
	let t = e instanceof L, n = e.ports.filter((e) => e.media !== "console");
	return [
		`OpenPacketLab Network Operating System, ${e.model}, Version 1.0`,
		"Technical support: https://github.com/Lin8x/OpenPacketLab",
		"Copyright (c) The OpenPacketLab contributors. Licensed under Apache 2.0.",
		"",
		`${e.hostname} uptime is ${Pt(e)}`,
		"System returned to ROM by power-on",
		"",
		`${e.model} with 512K bytes of memory.`,
		`${n.filter((e) => e.media === "copper" || e.media === "fiber").length} Ethernet interfaces`,
		...t ? [`${n.filter((e) => e.media === "serial").length} Serial interfaces`] : [],
		"256K bytes of non-volatile configuration memory.",
		"",
		"Configuration register is 0x2102"
	].join("\n");
}
function It(e, t) {
	if (e instanceof L) {
		let n = e.cfg.interfaces[t], r = e.l3Interfaces().find((e) => e.name === t), i = n?.ip ?? "unassigned", a = /^loopback/i.test(t), o = e.parentPort(t), s = "down";
		return n?.shutdown ? s = "administratively down" : (a || o && o.isUp || t.startsWith("Vlan") && r?.isUp()) && (s = "up"), e.fabric?.port(t) ? {
			status: s,
			protocol: o?.isUp ? "up" : "down",
			ip: "unassigned",
			method: "unset"
		} : {
			status: s,
			protocol: r?.isUp() ? "up" : "down",
			ip: i,
			method: n?.ip ? "manual" : "unset"
		};
	}
	let n = e;
	if (t.startsWith("Vlan")) {
		let e = Number(t.slice(4)), r = n.cfg.svis[e], i = n.sviUp(e);
		return {
			status: r?.shutdown ? "administratively down" : e in n.cfg.vlans ? "up" : "down",
			protocol: i ? "up" : "down",
			ip: r?.ip ?? "unassigned",
			method: r?.ip ? "manual" : "unset"
		};
	}
	let r = n.port(t), i = n.portCfg(r);
	return {
		status: i.shutdown ? "administratively down" : r.isUp ? "up" : "down",
		protocol: r.isUp ? "up" : "down",
		ip: i.routed && i.ip ? i.ip : "unassigned",
		method: i.routed && i.ip ? "manual" : "unset"
	};
}
function Lt(e) {
	if (e instanceof L) return Object.keys(e.cfg.interfaces).sort(Rt);
	let t = e, n = t.ports.filter((e) => e.media !== "console").map((e) => e.name);
	for (let e of t.channels.values()) n.push(e.name);
	for (let e of Object.keys(t.cfg.svis)) n.push(`Vlan${e}`);
	return n;
}
function Rt(e, t) {
	return e.localeCompare(t, void 0, { numeric: !0 });
}
function zt(e) {
	let t = [`${B("Interface", 23)}${B("IP-Address", 16)}OK? ${B("Method", 7)}${B("Status", 22)}Protocol`];
	for (let n of Lt(e)) {
		let r = It(e, n);
		t.push(`${B(n, 23)}${B(r.ip, 16)}YES ${B(r.method, 7)}${B(r.status, 22)}${r.protocol}`);
	}
	return t.join("\n");
}
function Bt(e, t) {
	let n = [];
	for (let r of Lt(e)) {
		if (t && r.toLowerCase() !== t.toLowerCase()) continue;
		let i = It(e, r), a = e instanceof L ? e.parentPort(r) : e.port(r), o = e instanceof L ? e.fabric : e instanceof I ? e : void 0, c = r.startsWith("Vlan") ? Number(r.slice(4)) : void 0, l = c === void 0 ? void 0 : o?.sviBaseMac(c), u = c === void 0 ? e instanceof L ? e.l3Interfaces().find((e) => e.name === r)?.mac ?? a?.mac : a?.mac : o?.cfg.svis[c]?.mac ?? l, d = e instanceof L && a ? e.cfg.interfaces[a.name]?.bia ?? a.mac : l ?? u, f = r.startsWith("Port-channel") ? "EtherChannel" : r.startsWith("Serial") ? "Serial" : r.startsWith("Loopback") ? "Loopback" : r.startsWith("Vlan") ? "EtherSVI" : a?.speed === 1e3 ? "Gigabit Ethernet" : "Fast Ethernet";
		if (n.push(`${r} is ${i.status}, line protocol is ${i.protocol}${i.protocol === "down" && i.status === "up" && e instanceof I ? " (notconnect)" : ""}`), n.push(`  Hardware is ${f}${u && d && !r.startsWith("Serial") && !r.startsWith("Loopback") ? `, address is ${y(u)} (bia ${y(d)})` : ""}`), a?.description && n.push(`  Description: ${a.description}`), i.ip !== "unassigned") {
			let t = e instanceof L ? e.cfg.interfaces[r]?.mask : r.startsWith("Vlan") ? e.cfg.svis[Number(r.slice(4))]?.mask : e.cfg.ports[r]?.mask;
			t && n.push(`  Internet address is ${i.ip}/${s(t)}`);
		}
		let p = a && a.media !== "serial" ? a.oper : void 0, m = a && r.startsWith("Port-channel") ? a.speed * 1e3 : a ? a.speed >= 1 ? (p && a.link ? p.speed : a.speed) * 1e3 : 1544 : 8e6, h = a?.stats, g = h && h.inPackets + h.inErrors > 0 ? Math.max(1, Math.round(255 * (1 - h.inErrors / (h.inPackets + h.inErrors)))) : 255;
		if (n.push(`  MTU ${a?.mtu ?? 1500} bytes, BW ${m} Kbit/sec, DLY ${a && a.speed >= 1e3 ? 10 : a?.media === "serial" ? 2e4 : 100} usec,`), n.push(`     reliability ${g}/255, txload 1/255, rxload 1/255`), r.startsWith("Serial")) {
			let t = e;
			n.push(`  Encapsulation ${(t.cfg.interfaces[r]?.encapsulation ?? "hdlc").toUpperCase()}, loopback not set, keepalive set (10 sec)`), a?.link && n.push(`  ${t.isDce(a) ? "DCE" : "DTE"} V.35, clock rate ${t.cfg.interfaces[r]?.clockRate ?? "not set"}`);
		} else if (a && !r.startsWith("Vlan")) {
			n.push("  Encapsulation ARPA, loopback not set");
			let e = a.oper, t = a.speedSetting === "auto" && a.duplexSetting === "auto";
			n.push(`  ${e.duplex === "full" ? "Full" : "Half"}-duplex, ${e.speed}Mb/s, media type is ${a.media === "fiber" ? "SFP" : "RJ45"}${t && a.media === "copper" ? " (auto)" : ""}`);
		}
		n.push(`  Last input ${h && h.inPackets ? "00:00:01" : "never"}, output ${h && h.outPackets ? "00:00:01" : "never"}, output hang never`), n.push(`  Last clearing of "show interface" counters ${h && h.lastClear ? cn(e, h.lastClear) : "never"}`), n.push(`  Input queue: 0/75/${h?.inputDrops ?? 0}/0 (size/max/drops/flushes); Total output drops: 0`), n.push("  Queueing strategy: fifo"), h && (n.push(`     ${h.inPackets} packets input, ${h.inBytes} bytes, 0 no buffer`), n.push(`     Received ${h.inBroadcasts} broadcasts (0 multicasts)`), n.push(`     ${h.runts} runts, ${h.giants} giants, 0 throttles`), n.push(`     ${h.inErrors} input errors, ${h.crc} CRC, 0 frame, 0 overrun, 0 ignored`), n.push("     0 watchdog, 0 multicast, 0 pause input"), n.push(`     ${h.outPackets} packets output, ${h.outBytes} bytes, 0 underruns`), n.push(`     ${h.outErrors} output errors, ${h.collisions} collisions, ${h.resets} interface resets`), n.push("     0 unknown protocol drops"), n.push(`     0 babbles, ${h.lateCollisions} late collision, 0 deferred`), n.push("     0 lost carrier, 0 no carrier, 0 pause output"));
	}
	return n.join("\n") || "% Invalid interface";
}
var Vt = "Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP\n       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area\n       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2\n       E1 - OSPF external type 1, E2 - OSPF external type 2, E - EGP\n       i - IS-IS, L1 - IS-IS level-1, L2 - IS-IS level-2, ia - IS-IS inter area\n       * - candidate default, U - per-user static route, o - ODR\n       P - periodic downloaded static route";
function Ht(e, t) {
	let n = (e instanceof L, e.stack);
	if (!n.forwarding) {
		let e = n.defaultGateway;
		return e ? `Default gateway is ${e}\n\nHost               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty` : "Default gateway is not set\n\nHost               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty";
	}
	let r = n.routingTable();
	t === "connected" ? r = r.filter((e) => e.code === "C" || e.code === "L") : t === "static" ? r = r.filter((e) => e.code === "S") : t === "rip" ? r = r.filter((e) => e.code === "R") : t === "ospf" ? r = r.filter((e) => e.code === "O") : t === "eigrp" && (r = r.filter((e) => e.code === "D"));
	let i = r.find((e) => e.prefix === 0), a = [Vt, ""];
	a.push(i ? `Gateway of last resort is ${i.nextHop ?? "0.0.0.0"} to network 0.0.0.0` : "Gateway of last resort is not set"), a.push("");
	let o = /* @__PURE__ */ new Map();
	for (let e of r) {
		let t = Number(e.network.split(".")[0]), n = t < 128 ? 8 : t < 192 ? 16 : 24, r = u(e.network, [
			"0.0.0.0",
			"255.0.0.0",
			"255.255.0.0",
			"255.255.255.0"
		][n / 8]), i = e.prefix === 0 ? "0.0.0.0/0" : `${r}/${n}`;
		o.has(i) || o.set(i, []), o.get(i).push(e);
	}
	for (let [e, t] of o) {
		if (t.length > 1 || t[0].prefix !== Number(e.split("/")[1]) && t[0].prefix !== 0) {
			let n = new Set(t.map((e) => e.prefix)), r = new Set(t.map((e) => e.network + "/" + e.prefix));
			a.push(`     ${e.split("/")[0]}/${e.split("/")[1]} is ${n.size > 1 ? "variably " : ""}subnetted, ${r.size} subnets${n.size > 1 ? `, ${n.size} masks` : ""}`);
		}
		for (let e of t) a.push(Ut(e, n.now));
	}
	return a.join("\n");
}
function Ut(e, t) {
	let n = e.code + (e.candidateDefault ? "*" : "") + (e.subtype ?? ""), r = `${e.network}/${e.prefix}`, i = `${B(n, 9)}${r}`, a = Math.max(0, Math.floor((t - (e.age ?? t)) / 1e3)), o = [
		Math.floor(a / 3600),
		Math.floor(a / 60) % 60,
		a % 60
	].map((e) => String(e).padStart(2, "0")).join(":");
	return e.code === "C" || e.code === "L" || e.code === "S" && !e.nextHop ? `${i} is directly connected, ${e.iface}` : `${i} [${e.ad}/${e.metric}] via ${e.nextHop}${e.iface && e.age !== void 0 ? `, ${o}, ${e.iface}` : e.iface ? `, ${e.iface}` : ""}`;
}
function Wt(e) {
	let t = (e instanceof L, e.stack), n = ["Protocol  Address          Age (min)  Hardware Addr   Type   Interface"];
	for (let e of t.interfaces()) e.ip && e.isUp() && !/^loopback/i.test(e.name) && n.push(`Internet  ${B(e.ip, 17)}${B("-", 11)}${B(y(e.mac), 16)}ARPA   ${e.name}`);
	for (let e of t.arpTable()) n.push(`Internet  ${B(e.ip, 17)}${B(e.static ? "-" : e.age, 11)}${B(y(e.mac), 16)}ARPA   ${e.iface}`);
	return n.join("\n");
}
function Gt(e) {
	let t = [
		"          Mac Address Table",
		"-------------------------------------------",
		"",
		"Vlan    Mac Address       Type        Ports",
		"----    -----------       --------    -----"
	];
	for (let n of e.macTableEntries()) t.push(`${B(n.vlan, 8)}${B(y(n.mac), 18)}${B(n.type, 12)}${n.port}`);
	return t.push(`Total Mac Addresses for this criterion: ${e.macTableEntries().length}`), t.join("\n");
}
function Kt(e, t = !0) {
	let n = [`${B("VLAN", 5)}${B("Name", 33)}${B("Status", 10)}Ports`, `${"-".repeat(4)} ${"-".repeat(32)} ${"-".repeat(9)} ${"-".repeat(31)}`];
	for (let [t, r] of Object.entries(e.cfg.vlans).sort((e, t) => Number(e[0]) - Number(t[0]))) {
		let i = Number(t), a = e.forwardingPorts().filter((t) => t.media !== "console" && e.opMode(t) === "access" && e.portCfg(t).accessVlan === i).map((e) => e.short), o = i >= 1002 && i <= 1005 ? "act/unsup" : "active", s = [];
		for (let e = 0; e < a.length; e += 4) s.push(a.slice(e, e + 4).join(", "));
		n.push(`${B(i, 5)}${B(r, 33)}${B(o, 10)}${s[0] ?? ""}`);
		for (let e of s.slice(1)) n.push(`${" ".repeat(48)}${e}`);
	}
	if (!t) {
		n.push("", "VLAN Type  SAID       MTU   Parent RingNo BridgeNo Stp  BrdgMode Trans1 Trans2");
		for (let t of Object.keys(e.cfg.vlans)) n.push(`${B(t, 5)}enet  ${B(1e5 + Number(t), 11)}1500  -      -      -        -    -        0      0`);
	}
	return n.join("\n");
}
function qt(e) {
	let t = e.forwardingPorts().filter((t) => t.media !== "console" && e.opMode(t) === "trunk" && t.isUp);
	if (!t.length) return "";
	let n = [`${B("Port", 12)}${B("Mode", 13)}${B("Encapsulation", 15)}${B("Status", 13)}Native vlan`];
	for (let r of t) {
		let t = e.portCfg(r);
		n.push(`${B(r.short, 12)}${B(t.mode === "trunk" ? "on" : "auto", 13)}${B("802.1q", 15)}${B("trunking", 13)}${t.nativeVlan}`);
	}
	n.push("", `${B("Port", 12)}Vlans allowed on trunk`);
	for (let r of t) {
		let t = e.portCfg(r);
		n.push(`${B(r.short, 12)}${t.allowed === "all" ? "1-4094" : z(t.allowed)}`);
	}
	n.push("", `${B("Port", 12)}Vlans allowed and active in management domain`);
	for (let r of t) n.push(`${B(r.short, 12)}${z(e.portVlans(r))}`);
	n.push("", `${B("Port", 12)}Vlans in spanning tree forwarding state and not pruned`);
	for (let r of t) n.push(`${B(r.short, 12)}${r.stpState === "forwarding" ? z(e.portVlans(r)) : "none"}`);
	return n.join("\n");
}
function Jt(e) {
	let t = e.etherChannels(), n = [
		"Flags: D - down, P - bundled, s - suspended, H - LACP hot standby, U - in use, S - Layer 2, R - Layer 3",
		"Number of channel-groups in use: " + t.length,
		"Group  Port-channel  Protocol  Ports"
	];
	for (let { group: e, port: r, routed: i, protocol: a, members: o } of t) {
		let t = r.short + "(" + (i ? "R" : "S") + (r.isUp ? "U" : "D") + ")", s = o.map((e) => e.port.short + "(" + e.state + ")").join(" ");
		n.push(B(e, 7) + B(t, 14) + B(a, 10) + s);
		for (let e of o) e.reason && n.push("  " + e.port.short + ": " + e.reason);
		for (let e of r.diagnostics()) n.push("  " + r.short + ": " + e);
	}
	return n.join("\n");
}
function Yt(e) {
	if (!e.cfg.stp.enabled) return "No spanning tree instance exists.";
	let { rootId: t, rootCost: n, rootPort: r } = e.rootInfo(), i = e.bridgeId(), [a, o] = [t.split(".")[0], t.slice(t.indexOf(".") + 1)], [s, c] = [i.split(".")[0], i.slice(i.indexOf(".") + 1)], l = [
		"VLAN0001",
		`  Spanning tree enabled protocol ${e.cfg.stp.mode === "rapid-pvst" ? "rstp" : "ieee"}`,
		`  Root ID    Priority    ${a}`,
		`             Address     ${o}`,
		t === i ? "             This bridge is the root" : `             Cost        ${n}\n             Port        ${r ? e.portNumber(r) : 0} (${r?.name ?? ""})`,
		"             Hello Time  2 sec  Max Age 20 sec  Forward Delay 15 sec",
		"",
		`  Bridge ID  Priority    ${s}  (priority ${e.cfg.stp.priority} sys-id-ext 1)`,
		`             Address     ${c}`,
		"             Hello Time  2 sec  Max Age 20 sec  Forward Delay 15 sec",
		"             Aging Time  20",
		"",
		`${B("Interface", 20)}${B("Role", 5)}${B("Sts", 4)}${B("Cost", 10)}${B("Prio.Nbr", 9)}Type`,
		`${"-".repeat(19)} ${"-".repeat(4)} ${"-".repeat(3)} ${"-".repeat(9)} ${"-".repeat(8)} ${"-".repeat(24)}`
	];
	for (let t of e.forwardingPorts()) {
		if (t.media === "console" || !t.isUp || e.opMode(t) === "routed") continue;
		let n = {
			root: "Root",
			designated: "Desg",
			alternate: "Altn",
			disabled: "Disa"
		}[e.stp.get(t)?.role ?? "disabled"], r = {
			forwarding: "FWD",
			blocking: "BLK",
			listening: "LIS",
			learning: "LRN",
			disabled: "DIS"
		}[t.stpState], i = t.speed >= 1e3 ? 4 : t.speed >= 100 ? 19 : 100;
		l.push(`${B(t.short, 20)}${B(n, 5)}${B(r, 4)}${B(i, 10)}${B(`128.${e.portNumber(t)}`, 9)}P2p${e.portCfg(t).portfast ? " Edge" : ""}`);
	}
	return l.join("\n");
}
function Xt(e, t = !1) {
	if (t) {
		let t = [];
		for (let n of e.neighbors.values()) t.push("-------------------------", `Device ID: ${n.device}`, "Entry address(es):", ...n.ip ? [`  IP address: ${n.ip}`] : [], `Platform: ${n.model},  Capabilities: ${n.capabilities === "R" ? "Router" : n.capabilities === "S" ? "Switch" : "Router Switch"}`, `Interface: ${n.localPort},  Port ID (outgoing port): ${n.remotePort}`, "Holdtime: 120 sec", "");
		return t.join("\n");
	}
	let n = [
		"Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge",
		"                  S - Switch, H - Host, I - IGMP, r - Repeater, P - Phone",
		`${B("Device ID", 17)}${B("Local Intrfce", 18)}${B("Holdtme", 10)}${B("Capability", 12)}${B("Platform", 22)}Port ID`
	];
	for (let t of e.neighbors.values()) n.push(`${B(t.device, 17)}${B(yt(t.localPort), 18)}${B(120, 10)}${B(t.capabilities, 12)}${B(t.model, 22)}${yt(t.remotePort)}`);
	return n.join("\n");
}
function Zt(e, t) {
	let n = [];
	for (let [r, i] of Object.entries(e.cfg.acls)) if (!(t && t !== r)) {
		/^\d+$/.test(r), n.push(`${i.type === "standard" ? "Standard" : "Extended"} IP access list ${r}`);
		for (let e of i.entries) e.action !== "remark" && n.push(`    ${e.seq} ${rt(i, e)}${e.matches ? ` (${e.matches} match(es))` : ""}`);
	}
	return n.join("\n");
}
function Qt(e) {
	let t = e.cfg.dhcpSnooping, n = [
		"Switch DHCP snooping is " + (t?.enabled ? "enabled" : "disabled"),
		"DHCP snooping is configured on following VLANs:",
		z(t?.vlans ?? []) || "none",
		"DHCP snooping is operational on following VLANs:",
		z([...e.snooping.active]) || "none",
		"Interface                   Trusted"
	];
	for (let t of e.forwardingPorts()) t.media !== "console" && e.portCfg(t).dhcpSnoopingTrust && !e.portCfg(t).routed && n.push(B(t.name, 28) + "yes");
	return n.join("\n");
}
function $t(e) {
	let t = e.net?.time ?? 0, n = e.snooping.bindings(t), r = ["MacAddress        IpAddress        Lease(sec)  Type             VLAN    Interface"];
	for (let e of n) {
		let n = Math.ceil((e.expires - t) / 1e3);
		r.push(B(y(e.mac), 18) + B(e.ip, 17) + B(n, 12) + "dhcp-snooping    " + B(e.vlan, 8) + e.port);
	}
	return r.push("Total number of bindings: " + n.length), r.join("\n");
}
function en(e) {
	e.dhcpServer.expire();
	let t = ["IP address       Client-ID/              Lease expiration        Type", "                 Hardware address"];
	for (let n of e.dhcpServer.bindings.values()) t.push(`${B(n.ip, 17)}${B(y(n.mac), 24)}${B("--", 24)}Automatic`);
	return t.join("\n");
}
function tn(e) {
	let t = [`${B("Pro", 5)}${B("Inside global", 22)}${B("Inside local", 22)}${B("Outside local", 22)}Outside global`];
	for (let n of e.cfg.nat.statics) t.push(`${B(n.proto ?? "---", 5)}${B(n.global + (n.globalPort ? ":" + n.globalPort : ""), 22)}${B(n.inside + (n.insidePort ? ":" + n.insidePort : ""), 22)}${B("---", 22)}---`);
	for (let n of e.natTable) {
		if (n.static) continue;
		let e = n.insideGlobal + (n.insideGlobalPort === void 0 ? "" : `:${n.insideGlobalPort}`), r = n.insideLocal + (n.insideLocalPort === void 0 ? "" : `:${n.insideLocalPort}`), i = n.outside ? n.outside + (n.outsidePort !== void 0 && n.proto !== "icmp" ? `:${n.outsidePort}` : n.proto === "icmp" ? `:${n.insideLocalPort}` : "") : "---";
		t.push(`${B(n.proto === "any" ? "---" : n.proto, 5)}${B(e, 22)}${B(r, 22)}${B(i, 22)}${i}`);
	}
	return t.join("\n");
}
function nn(e) {
	let t = [`${B("Neighbor ID", 16)}${B("Pri", 5)}${B("State", 17)}${B("Dead Time", 11)}${B("Address", 16)}Interface`], n = e.net?.time ?? 0;
	for (let r of e.routing.ospfNeighbors.values()) {
		let e = Math.max(0, r.dead - Math.floor((n - r.lastHello) / 1e3)), i = [
			Math.floor(e / 3600),
			Math.floor(e / 60) % 60,
			e % 60
		].map((e) => String(e).padStart(2, "0")).join(":");
		t.push(`${B(r.rid, 16)}${B(r.priority, 5)}${B(r.state === "FULL" ? "FULL/  -" : r.state + "/  -", 17)}${B(i, 11)}${B(r.ip, 16)}${r.iface}`);
	}
	return t.join("\n");
}
function rn(e) {
	let t = e.cfg.routing.ospf;
	if (!t) return "";
	let n = [
		`            OSPF Router with ID (${e.routing.routerId()}) (Process ID ${t.pid})`,
		"",
		"                Router Link States (Area 0)",
		"",
		"Link ID         ADV Router      Age         Seq#       Checksum Link count"
	];
	for (let t of e.routing.lsdb.values()) n.push(`${B(t.routerId, 16)}${B(t.routerId, 16)}${B(1, 12)}0x${(0x80000000 + t.seq).toString(16)} 0x00${(t.seq * 7919 % 65535).toString(16).padStart(4, "0")} ${t.links.length}`);
	return n.join("\n");
}
function an(e) {
	let t = [
		`EIGRP-IPv4 Neighbors for AS(${e.cfg.routing.eigrp?.asn ?? 0})`,
		"H   Address         Interface       Hold Uptime    SRTT   RTO   Q   Seq",
		"                                    (sec)          (ms)        Cnt Num"
	], n = 0, r = e.net?.time ?? 0;
	for (let i of e.routing.eigrpNeighbors.values()) {
		let e = Math.floor((r - i.uptime) / 1e3);
		t.push(`${B(n++, 4)}${B(i.ip, 16)}${B(yt(i.iface), 16)}${B(15 - Math.floor((r - i.lastHello) / 1e3), 5)}${B(`00:${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}`, 10)}${B(1, 7)}${B(200, 6)}${B(0, 4)}${i.routes.length}`);
	}
	return t.join("\n");
}
function on(e) {
	let t = [], n = e.cfg.routing;
	return n.rip && t.push("Routing Protocol is \"rip\"", "  Sending updates every 30 seconds", "  Invalid after 180 seconds, hold down 180, flushed after 240", `  Redistributing: rip${n.rip.redistributeStatic ? ", static" : ""}`, `  Default version control: send version ${n.rip.version}, receive ${n.rip.version === 2 ? "2" : "any version"}`, `  Automatic network summarization is ${n.rip.autoSummary ? "in effect" : "not in effect"}`, "  Maximum path: " + (n.rip.maximumPaths ?? 4), "  Routing for Networks:", ...n.rip.networks.map((e) => `\t${e}`), ...n.rip.passive.length ? ["  Passive Interface(s):", ...n.rip.passive.map((e) => `\t${e}`)] : [], "  Distance: (default is 120)", ""), n.ospf && t.push(`Routing Protocol is "ospf ${n.ospf.pid}"`, `  Router ID ${e.routing.routerId()}`, "  Number of areas in this router is 1. 1 normal 0 stub 0 nssa", "  Maximum path: " + (n.ospf.maximumPaths ?? 6), "  Routing for Networks:", ...n.ospf.networks.map((e) => `    ${e.network} ${e.wildcard} area ${e.area}`), ...n.ospf.passive.length ? ["  Passive Interface(s):", ...n.ospf.passive.map((e) => `    ${e}`)] : [], "  Distance: (default is 110)", ""), n.eigrp && t.push(`Routing Protocol is "eigrp ${n.eigrp.asn}"`, "  EIGRP-IPv4 Protocol for AS(" + n.eigrp.asn + ")", "    Metric weight K1=1, K2=0, K3=1, K4=0, K5=0", `    Router-ID: ${e.routing.routerId()}`, `  Automatic Summarization: ${n.eigrp.autoSummary ? "enabled" : "disabled"}`, "  Maximum path: 4", "  Routing for Networks:", ...n.eigrp.networks.map((e) => `     ${e.network}${e.wildcard ? " " + e.wildcard : ""}`), "  Distance: internal 90 external 170", ""), t.join("\n");
}
function sn(e, t) {
	if (t) {
		let n = e.port(t);
		if (!n) return "% Invalid interface";
		let r = e.portCfg(n);
		return [
			`Port Security              : ${r.security.enabled ? "Enabled" : "Disabled"}`,
			`Port Status                : ${r.errDisabled ? "Secure-shutdown" : r.security.enabled && n.isUp ? "Secure-up" : "Secure-down"}`,
			`Violation Mode             : ${r.security.violation[0].toUpperCase() + r.security.violation.slice(1)}`,
			"Aging Time                 : 0 mins",
			"Aging Type                 : Absolute",
			"SecureStatic Address Aging : Disabled",
			`Maximum MAC Addresses      : ${r.security.max}`,
			`Total MAC Addresses        : ${r.security.macs.length}`,
			"Configured MAC Addresses   : 0",
			`Sticky MAC Addresses       : ${r.security.sticky ? r.security.macs.length : 0}`,
			`Last Source Address:Vlan   : ${r.security.macs.length ? y(r.security.macs[r.security.macs.length - 1]) + ":" + r.accessVlan : "0000.0000.0000:0"}`,
			`Security Violation Count   : ${+!!r.errDisabled}`
		].join("\n");
	}
	let n = [
		"Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action",
		"                (Count)       (Count)          (Count)",
		"----------------------------------------------------------------------------"
	];
	for (let t of e.ports) {
		let r = e.cfg.ports[t.name];
		r?.security.enabled && n.push(`${B(t.short, 13)}${B(r.security.max, 15)}${B(r.security.macs.length, 13)}${B(+!!r.errDisabled, 19)}${r.security.violation[0].toUpperCase() + r.security.violation.slice(1)}`);
	}
	return n.push("----------------------------------------------------------------------------"), n.join("\n");
}
function cn(e, t) {
	let n = Math.max(0, Math.floor(((e.net?.time ?? 0) - t) / 1e3));
	return `${String(Math.floor(n / 3600)).padStart(2, "0")}:${String(Math.floor(n / 60) % 60).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}
function ln(e) {
	let t = e.ports.filter((e) => e.media !== "console"), n = [`${B("Port", 10)}${B("Align-Err", 12)}${B("FCS-Err", 12)}${B("Xmit-Err", 12)}${B("Rcv-Err", 12)}${B("UnderSize", 12)}OutDiscards`];
	for (let e of t) n.push(`${B(e.short, 10)}${B(0, 12)}${B(e.stats.crc, 12)}${B(e.stats.outErrors, 12)}${B(e.stats.inErrors, 12)}${B(e.stats.runts, 12)}0`);
	n.push("", `${B("Port", 10)}${B("Single-Col", 12)}${B("Multi-Col", 12)}${B("Late-Col", 12)}${B("Excess-Col", 12)}${B("Carri-Sen", 12)}${B("Runts", 8)}Giants`);
	for (let e of t) n.push(`${B(e.short, 10)}${B(e.stats.collisions - e.stats.lateCollisions, 12)}${B(0, 12)}${B(e.stats.lateCollisions, 12)}${B(0, 12)}${B(0, 12)}${B(e.stats.runts, 8)}${e.stats.giants}`);
	return n.join("\n");
}
function un(e) {
	let t = [`${B("Port", 10)}${B("Name", 19)}${B("Status", 13)}${B("Vlan", 11)}${B("Duplex", 7)}${B("Speed", 7)}Type`];
	for (let n of e.ports) {
		if (n.media === "console") continue;
		let r = e.portCfg(n), i = r.errDisabled ? "err-disabled" : r.shutdown ? "disabled" : n.isUp ? "connected" : "notconnect", a = e.opMode(n) === "trunk" ? "trunk" : e.opMode(n) === "routed" ? "routed" : String(r.accessVlan), o = n.oper, s = n.duplexSetting === "auto" ? n.isUp ? `a-${o.duplex}` : "auto" : n.duplexSetting, c = n.speedSetting === "auto" ? n.isUp ? `a-${o.speed}` : "auto" : String(n.speedSetting);
		t.push(`${B(n.short, 10)}${B(r.description.slice(0, 18), 19)}${B(i, 13)}${B(a, 11)}${B(s, 7)}${B(c, 7)}${n.media === "fiber" ? "1000BaseSX SFP" : n.speed === 1e3 ? "10/100/1000BaseTX" : "10/100BaseTX"}`);
	}
	return t.join("\n");
}
function dn(e) {
	let t = e.ios, n = [
		"!",
		"version 1.0",
		"no service timestamps log datetime msec",
		"no service timestamps debug datetime msec",
		t.passwordEncryption ? "service password-encryption" : "no service password-encryption",
		"!",
		`hostname ${e.hostname}`,
		"!"
	];
	return t.enableSecret && n.push(`enable secret 5 ${Nt(t.enableSecret)}`), t.enablePassword && n.push(`enable password ${t.passwordEncryption ? "7 " + kt(t.enablePassword) : t.enablePassword}`), (t.enableSecret || t.enablePassword) && n.push("!"), n;
}
function fn(e) {
	let t = e.ios, n = [];
	t.domainLookup || n.push("no ip domain-lookup"), t.domainName && n.push(`ip domain-name ${t.domainName}`);
	for (let e of t.users) n.push(`username ${e.name}${e.privilege === 1 ? "" : ` privilege ${e.privilege}`} secret 5 ${Nt(e.secret)}`);
	return t.sshKeyBits && n.push("ip ssh version 2"), t.cdp || n.push("no cdp run"), t.lldp, n.length && n.push("!"), n;
}
function pn(e) {
	let t = e.ios, n = (e) => t.passwordEncryption ? `7 ${kt(e)}` : e, r = [];
	t.banner && r.push(`banner motd ^C${t.banner}^C`, "!");
	for (let e of t.extra) r.push(e);
	return t.extra.length && r.push("!"), r.push("line con 0"), t.consolePassword && r.push(` password ${n(t.consolePassword)}`), t.logging.synchronous && r.push(" logging synchronous"), t.consoleLogin && r.push(" login"), r.push("!"), e instanceof L && r.push("line aux 0", "!"), r.push("line vty 0 4"), t.vtyPassword && r.push(` password ${n(t.vtyPassword)}`), t.vtyLogin === "password" && r.push(" login"), t.vtyLogin === "local" && r.push(" login local"), t.vtyTransport !== "all" && r.push(` transport input ${t.vtyTransport}`), r.push("!", "end"), r;
}
function mn(e) {
	let t = [];
	for (let [n, r] of Object.entries(e.cfg.acls)) if (/^\d+$/.test(n)) for (let e of r.entries) t.push(`access-list ${n} ${rt(r, e)}`);
	else {
		t.push(`ip access-list ${r.type} ${n}`);
		for (let e of r.entries) t.push(` ${rt(r, e)}`);
	}
	return t.length && t.push("!"), t;
}
function hn(e) {
	let t = [];
	return e.ospf && t.push(` ip ospf ${e.ospf.pid} area ${e.ospf.area}`), e.ospfCost && t.push(` ip ospf cost ${e.ospfCost}`), e.ospfHello && t.push(` ip ospf hello-interval ${e.ospfHello}`), e.ospfDead && t.push(` ip ospf dead-interval ${e.ospfDead}`), t;
}
function gn(e) {
	let t = [], n = e.cfg.routing;
	if (n.eigrp) {
		t.push(`router eigrp ${n.eigrp.asn}`), n.eigrp.routerId && t.push(` eigrp router-id ${n.eigrp.routerId}`);
		for (let e of n.eigrp.passive) t.push(` passive-interface ${e}`);
		for (let e of n.eigrp.networks) t.push(` network ${e.network}${e.wildcard ? " " + e.wildcard : ""}`);
		n.eigrp.redistributeStatic && t.push(" redistribute static"), n.eigrp.autoSummary || t.push(" no auto-summary"), t.push("!");
	}
	if (n.ospf) {
		if (t.push(`router ospf ${n.ospf.pid}`), n.ospf.maximumPaths && t.push(" maximum-paths " + n.ospf.maximumPaths), n.ospf.routerId && t.push(` router-id ${n.ospf.routerId}`), t.push(" log-adjacency-changes"), n.ospf.refBandwidth !== 100 && t.push(` auto-cost reference-bandwidth ${n.ospf.refBandwidth}`), n.ospf.passiveDefault) {
			t.push(" passive-interface default");
			for (let e of n.ospf.activeExceptions ?? []) t.push(" no passive-interface " + e);
		}
		for (let e of n.ospf.passive) t.push(` passive-interface ${e}`);
		for (let e of n.ospf.networks) t.push(` network ${e.network} ${e.wildcard} area ${e.area}`);
		n.ospf.defaultOriginate && t.push(" default-information originate"), t.push("!");
	}
	if (n.rip) {
		t.push("router rip"), n.rip.version === 2 && t.push(" version 2");
		for (let e of n.rip.passive) t.push(` passive-interface ${e}`);
		for (let e of n.rip.networks) t.push(` network ${e}`);
		n.rip.maximumPaths && t.push(" maximum-paths " + n.rip.maximumPaths), n.rip.defaultOriginate && t.push(" default-information originate"), n.rip.redistributeStatic && t.push(" redistribute static"), n.rip.redistributeConnected && t.push(" redistribute connected"), n.rip.autoSummary || t.push(" no auto-summary"), t.push("!");
	}
	return t;
}
function _n(e) {
	return e.map((e) => `ip route ${e.network} ${e.mask}${e.iface ? " " + e.iface : ""}${e.nextHop ? " " + e.nextHop : ""}${e.ad === 1 ? "" : " " + e.ad}`);
}
function vn(e) {
	let t = [...dn(e)];
	if (e instanceof L || e instanceof I && e.layer3) {
		e.cfg.serviceDhcp === !1 && t.push("no service dhcp");
		let n = e.cfg;
		for (let e of n.dhcpExcluded) t.push(`ip dhcp excluded-address ${e.from}${e.to === e.from ? "" : " " + e.to}`);
		n.dhcpExcluded.length && t.push("!");
		for (let e of n.dhcpPools) {
			if (t.push(`ip dhcp pool ${e.name}`), e.network && t.push(` network ${e.network} ${e.mask}`), e.defaultRouter && t.push(` default-router ${e.defaultRouter}`), e.dns && t.push(` dns-server ${e.dns}`), e.tftpServers?.length && t.push(` option 150 ip ${e.tftpServers.join(" ")}`), e.lease !== void 0) {
				let n = Math.floor(e.lease % 3600 / 60);
				t.push(e.lease === 0x7fffffff ? " lease infinite" : " lease " + Math.floor(e.lease / 86400) + " " + Math.floor(e.lease % 86400 / 3600) + (n ? " " + n : ""));
			}
			e.domain && t.push(` domain-name ${e.domain}`), t.push("!");
		}
	}
	if (e instanceof L) {
		let n = e.cfg;
		if (t.push(...fn(e)), n.ipRouting || t.push("no ip routing", "!"), n.ipv6CefDisabled && t.push("no ipv6 cef"), (n.pvstDefault || e.fabric) && t.push("spanning-tree mode pvst"), e.fabric) for (let [n, r] of Object.entries(e.fabric.cfg.vlans)) n === "1" || +n >= 1002 && +n <= 1005 || t.push("vlan " + n, " name " + r, "!");
		for (let r of Object.keys(n.interfaces).sort(Rt)) {
			let i = n.interfaces[r];
			if (t.push(`interface ${r}`), i.description && t.push(` description ${i.description}`), e.fabric?.port(r)) {
				let n = e.fabric.portCfg(r);
				n.mode !== "dynamic" && t.push(" switchport mode " + n.mode), n.accessVlan !== 1 && t.push(" switchport access vlan " + n.accessVlan), n.voiceVlan && t.push(" switchport voice vlan " + n.voiceVlan), n.nativeVlan !== 1 && t.push(" switchport trunk native vlan " + n.nativeVlan), n.allowed !== "all" && t.push(" switchport trunk allowed vlan " + (n.allowed.join(",") || "none")), i.shutdown && t.push(" shutdown"), t.push("!");
				continue;
			}
			i.dot1q !== void 0 && t.push(` encapsulation dot1Q ${i.dot1q}${i.native ? " native" : ""}`), i.mac && (i.bia || r.includes(".") || r.startsWith("Vlan")) && t.push(` mac-address ${y(i.mac)}`), i.encapsulation === "ppp" && t.push(" encapsulation ppp"), i.bandwidth && t.push(` bandwidth ${i.bandwidth}`), i.dhcpClient ? t.push(" ip address dhcp") : i.ip && i.mask ? t.push(` ip address ${i.ip} ${i.mask}`) : t.push(" no ip address");
			for (let e of i.helpers) t.push(` ip helper-address ${e}`);
			i.aclIn && t.push(` ip access-group ${i.aclIn} in`), i.aclOut && t.push(` ip access-group ${i.aclOut} out`), t.push(...Me(n.standby, r)), i.nat && t.push(` ip nat ${i.nat}`), t.push(...hn(i));
			let a = e.port(r);
			i.mtu && i.mtu !== 1500 && t.push(` mtu ${i.mtu}`), a && a.media === "copper" && t.push(` duplex ${i.duplex ?? "auto"}`, ` speed ${i.speed ?? "auto"}`), i.clockRate && t.push(` clock rate ${i.clockRate}`), i.shutdown && t.push(" shutdown"), t.push("!");
		}
		t.push(...gn(e));
		for (let [e, r] of Object.entries(n.nat.pools)) t.push(`ip nat pool ${e} ${r.start} ${r.end} netmask ${r.mask}`);
		for (let e of n.nat.rules) t.push(`ip nat inside source list ${e.acl} ${e.iface ? "interface " + e.iface : "pool " + e.pool}${e.overload ? " overload" : ""}`);
		for (let e of n.nat.statics) t.push(e.proto ? `ip nat inside source static ${e.proto} ${e.inside} ${e.insidePort} ${e.global} ${e.globalPort}` : `ip nat inside source static ${e.inside} ${e.global}`);
		t.push("ip classless"), t.push(..._n(n.routes));
		for (let e of n.nameServers) t.push(`ip name-server ${e}`);
		for (let [e, r] of Object.entries(n.hosts)) t.push(`ip host ${e} ${r}`);
		t.push("!", "ip flow-export version 9", "!"), t.push(...mn(e));
	} else {
		let n = e, r = n.cfg;
		t.push(...fn(e)), n.layer3 && r.ipRouting && t.push("ip routing", "!"), r.dhcpSnooping?.vlans.length && t.push("ip dhcp snooping vlan " + z(r.dhcpSnooping.vlans)), r.dhcpSnooping?.enabled && t.push("ip dhcp snooping"), r.lacpPriority !== void 0 && t.push("lacp system-priority " + r.lacpPriority, "!");
		for (let e of (r.ports, [])) t.push(e);
		t.push(`spanning-tree mode ${r.stp.mode}`), r.stp.priority !== 32768 && t.push(`spanning-tree vlan 1 priority ${r.stp.priority}`), r.stp.enabled || t.push("no spanning-tree vlan 1"), t.push("!");
		for (let e of [...n.ports, ...n.channels.values()]) {
			if (e.media === "console") continue;
			let i = n.portCfg(e);
			if (t.push(`interface ${e.name}`), i.description && t.push(` description ${i.description}`), i.routed) t.push(" no switchport"), i.bandwidth && t.push(` bandwidth ${i.bandwidth}`), t.push(...hn(i)), i.ip && i.mask ? t.push(` ip address ${i.ip} ${i.mask}`) : t.push(" no ip address"), t.push(...Me(r.standby, e.name));
			else {
				if (i.mode === "access" && i.accessVlan !== 1 && t.push(` switchport access vlan ${i.accessVlan}`), i.voiceVlan && t.push(` switchport voice vlan ${i.voiceVlan}`), i.dhcpSnoopingTrust && t.push(" ip dhcp snooping trust"), i.mode === "trunk" && i.nativeVlan !== 1 && t.push(` switchport trunk native vlan ${i.nativeVlan}`), i.mode === "trunk" && i.allowed !== "all" && t.push(` switchport trunk allowed vlan ${z(i.allowed)}`), i.mode !== "dynamic" && t.push(` switchport mode ${i.mode}`), i.security.enabled && (t.push(" switchport port-security"), i.security.max !== 1 && t.push(` switchport port-security maximum ${i.security.max}`), i.security.violation !== "shutdown" && t.push(` switchport port-security violation ${i.security.violation}`), i.security.sticky)) {
					t.push(" switchport port-security mac-address sticky");
					for (let e of i.security.macs) t.push(` switchport port-security mac-address sticky ${y(e)}`);
				}
				i.portfast && t.push(" spanning-tree portfast"), i.bpduguard && t.push(" spanning-tree bpduguard enable");
			}
			i.speed !== "auto" && t.push(` speed ${i.speed}`), i.duplex !== "auto" && t.push(` duplex ${i.duplex}`), i.autoMdix !== void 0 && t.push(i.autoMdix ? " mdix auto" : " no mdix auto"), i.lacpPriority !== void 0 && t.push(" lacp port-priority " + i.lacpPriority), i.channelGroup && i.channelMode ? t.push(" channel-group " + i.channelGroup + " mode " + i.channelMode) : i.channelGroup && t.push(" ! channel-group " + i.channelGroup + " mode unknown"), i.shutdown && t.push(" shutdown"), t.push("!");
		}
		for (let [e, n] of Object.entries(r.svis)) {
			t.push(`interface Vlan${e}`), n.mac && t.push(` mac-address ${y(n.mac)}`), n.bandwidth && t.push(` bandwidth ${n.bandwidth}`), t.push(...hn(n)), n.description && t.push(` description ${n.description}`), n.ip && n.mask ? t.push(` ip address ${n.ip} ${n.mask}`) : t.push(" no ip address");
			for (let e of n.helpers) t.push(` ip helper-address ${e}`);
			t.push(...Me(r.standby, "Vlan" + e)), n.aclIn && t.push(` ip access-group ${n.aclIn} in`), n.aclOut && t.push(` ip access-group ${n.aclOut} out`), n.shutdown && t.push(" shutdown"), t.push("!");
		}
		r.defaultGateway && t.push(`ip default-gateway ${r.defaultGateway}`), n.layer3 && (t.push(...gn(n)), t.push("ip classless", ..._n(r.routes))), t.push("!"), t.push(...mn(n));
	}
	t.push(...pn(e));
	let n = t.join("\n");
	return `Building configuration...\n\nCurrent configuration : ${n.length} bytes\n${n}\n`;
}
function yn(e) {
	return `VLAN${String(e).padStart(4, "0")}`;
}
// src/engine/cli/session.ts
var bn = [
	"config",
	"if",
	"subif",
	"range",
	"line",
	"router",
	"vlan",
	"dhcp",
	"acl-std",
	"acl-ext"
], xn = [
	"if",
	"subif",
	"range",
	"line",
	"router",
	"vlan",
	"dhcp",
	"acl-std",
	"acl-ext"
], V = [
	"if",
	"subif",
	"range"
], Sn = {
	user: ">",
	priv: "#",
	config: "(config)#",
	if: "(config-if)#",
	subif: "(config-subif)#",
	range: "(config-if-range)#",
	line: "(config-line)#",
	router: "(config-router)#",
	vlan: "(config-vlan)#",
	dhcp: "(dhcp-config)#",
	"acl-std": "(config-std-nacl)#",
	"acl-ext": "(config-ext-nacl)#"
}, Cn = class {
	dev;
	mode = "user";
	ctx = { ifaces: [] };
	history = [];
	busy = !1;
	closed = !1;
	pending;
	remote;
	abortFn;
	commands = [];
	out = () => {};
	unlisten;
	vty = !1;
	buffer = "";
	constructor(e) {
		this.dev = e, this.register();
	}
	attach(e) {
		this.out = e, this.unlisten?.();
		let t = (e) => {
			this.vty || this.write(`\n${e}\n`);
		};
		this.dev.consoleListeners.add(t), this.unlisten = () => this.dev.consoleListeners.delete(t);
	}
	detach() {
		this.unlisten?.(), this.out = () => {};
	}
	write(e) {
		this.buffer += e, this.out(e);
	}
	get hostname() {
		return this.dev.hostname;
	}
	get hidden() {
		return this.remote ? this.remote.hidden : this.pending?.kind === "login" || this.pending?.kind === "enable";
	}
	prompt() {
		if (this.remote) return this.remote.prompt;
		if (this.pending) {
			if (this.pending.kind === "login" || this.pending.kind === "enable") return "Password: ";
			if (this.pending.kind === "confirm") return this.pending.prompt;
			if (this.pending.kind === "filename") return `Destination filename [${this.pending.def}]? `;
			if (this.pending.kind === "banner") return "";
		}
		return this.hostname + Sn[this.mode];
	}
	open() {
		this.closed = !1, this.mode = "user", this.ctx = { ifaces: [] }, this.dev.ios.banner && this.write(`${this.dev.ios.banner}\n\n`), this.dev.ios.consoleLogin && this.dev.ios.consolePassword && !this.vty && (this.write("\nUser Access Verification\n\n"), this.pending = {
			kind: "login",
			tries: 0
		});
	}
	finish() {
		this.busy = !1, this.abortFn = void 0, this.write(this.prompt());
	}
	input(e) {
		if (this.busy) return;
		let t = e.replace(/\r?\n$/, "");
		if (this.remote) return this.remoteInput(t);
		this.pending ? (this.write(this.hidden ? "\n" : `${t}\n`), this.handlePending(t), this.busy || this.write(this.prompt())) : (this.write(`${t}\n`), t.trim() && (this.history.push(t.trim()), this.history.length > 50 && this.history.shift()), this.exec(t), this.busy || this.write(this.prompt()));
	}
	abort() {
		this.abortFn && (this.abortFn(), this.write("\n"), this.finish());
	}
	end() {
		bn.includes(this.mode) && (this.write("^Z\n"), this.toPriv(), this.write(this.prompt()));
	}
	toPriv() {
		this.mode = "priv", this.ctx = { ifaces: [] }, this.dev.log("%SYS-5-CONFIG_I: Configured from console by console");
	}
	candidates(e) {
		return this.commands.filter((t) => t.cmd.modes.includes(this.mode) && (!e || t.cmd.no));
	}
	help(e) {
		let t = R(e), n = e.length === 0 || /\s$/.test(e), r = !1, i = !1;
		t[0] && "no".startsWith(t[0].toLowerCase()) && t[0].length >= 2 && (t.length > 1 || n) && this.mode !== "user" && this.mode !== "priv" ? (r = !0, t = t.slice(1)) : t[0]?.toLowerCase() === "do" && bn.includes(this.mode) && (t.length > 1 || n) && (i = !0, t = t.slice(1));
		let a = this.mode;
		i && (this.mode = "priv");
		let o = this.candidates(r).filter((e) => !e.cmd.hidden), s = Tt(t, o, n);
		this.mode = a;
		let c = n ? s.next : s.partial, l = /* @__PURE__ */ new Map();
		for (let e of c) l.has(e.word) || l.set(e.word, e.help);
		let u = [];
		if (!n) u.push([...l.keys()].sort().join("  "));
		else {
			let e = Math.max(12, ...[...l.keys()].map((e) => e.length + 2));
			for (let [t, n] of [...l.entries()].sort((e, t) => e[0].localeCompare(t[0]))) u.push(`  ${t.padEnd(e)}${n}`);
			s.canEnd && u.push("  <cr>");
		}
		return !u.length || u.length === 1 && !u[0] ? "% Unrecognized command\n" : u.join("\n") + "\n";
	}
	complete(e) {
		if (this.remote) return e;
		let t = R(e);
		if (!t.length || /\s$/.test(e)) return e;
		let n = !1, r = t;
		r.length > 1 && "no".startsWith(r[0].toLowerCase()) && r[0].length >= 2 && (n = !0, r = r.slice(1));
		let i = this.mode;
		r[0]?.toLowerCase() === "do" && bn.includes(this.mode) && r.length > 1 && (this.mode = "priv", r = r.slice(1));
		let a = Tt(r, this.candidates(n), !1);
		this.mode = i;
		let o = [...new Set(a.partial.map((e) => e.word).filter((e) => /^[a-z0-9-]+$/i.test(e) && e !== "WORD" && e !== "LINE"))];
		if (o.length !== 1) return e;
		let s = t[t.length - 1];
		if (/^[a-zA-Z-]+$/.test(s) && a.partial.some((e) => e.help === "Interface type")) {
			let t = Ct(o[0] + "0")?.replace(/0$/, "");
			if (t) return e.slice(0, e.length - s.length) + t;
		}
		return e.slice(0, e.length - s.length) + o[0] + " ";
	}
	exec(e) {
		let t = R(e);
		if (!t.length || t[0].startsWith("!")) return;
		let n = !1, r = !1;
		if (t[0].toLowerCase() === "do" && bn.includes(this.mode)) {
			if (r = !0, t = t.slice(1), !t.length) return this.write("% Incomplete command.\n");
		} else t.length > 1 && "no".startsWith(t[0].toLowerCase()) && t[0].length >= 2 && bn.includes(this.mode) && (n = !0, t = t.slice(1));
		let i = this.mode;
		r && (this.mode = "priv");
		try {
			this.dispatch(t, n, e);
		} finally {
			r && this.mode === "priv" && (this.mode = i);
		}
	}
	dispatch(e, t, n) {
		let r = this.candidates(t), i = Tt(e, r, !1);
		if (!i.full.length && t) for (let t of r) {
			for (let n = 1; n < t.tokens.length && !i.full.length; n++) {
				let r = Tt(e, [{
					...t,
					tokens: t.tokens.slice(0, n)
				}], !1);
				r.full.length && (i = {
					...r,
					full: r.full.map((e) => ({
						...e,
						syntax: t
					}))
				});
			}
			if (i.full.length) break;
		}
		if (!i.full.length && xn.includes(this.mode)) {
			let r = this.mode, i = this.ctx;
			if (this.mode = "config", Tt(e, this.candidates(t), !1).full.length) return this.ctx = { ifaces: [] }, this.dispatch(e, t, n);
			this.mode = r, this.ctx = i;
		}
		for (let t = 0; t < e.length; t++) {
			let i = Tt(e.slice(0, t + 1), r, !1), a = new Set(i.partial.filter((e) => e.lit).map((e) => e.word));
			if (a.size > 1 && !a.has(e[t].toLowerCase()) && !i.partial.some((e) => !e.lit)) return this.write(`% Ambiguous command:  "${n.trim()}"\n`);
		}
		if (!i.full.length) {
			if (i.incomplete) return this.write("% Incomplete command.\n");
			if ((this.mode === "user" || this.mode === "priv") && e.length === 1 && !t) return this.dev.ios.domainLookup ? (this.write(`Translating "${e[0]}"...domain server (255.255.255.255)\n`), this.write("% Unknown command or computer name, or unable to find computer address\n")) : this.write(`Translating "${e[0]}"\n% Unknown command or computer name, or unable to find computer address\n`);
			let r = this.caretOffset(n, i.failAt + +!!t);
			return this.write(`${" ".repeat(this.prompt().length + r)}^\n% Invalid input detected at '^' marker.\n\n`);
		}
		let a = /* @__PURE__ */ new Map();
		for (let e of i.full) for (let [t, n] of e.litAt) (a.get(t) ?? a.set(t, /* @__PURE__ */ new Set()).get(t)).add(n);
		for (let [t, r] of a) if (r.size > 1 && !r.has(e[t].toLowerCase())) return this.write(`% Ambiguous command: "${n.trim()}"\n`);
		let o = i.full.sort((e, t) => t.exact - e.exact || t.syntax.tokens.length - e.syntax.tokens.length || e.params - t.params)[0];
		try {
			o.syntax.cmd.run(o.args, t);
		} catch (e) {
			this.write(`% ${e.message}\n`);
		}
	}
	caretOffset(e, t) {
		let n = /\S+/g, r, i = 0;
		for (; r = n.exec(e);) {
			if (i === t) return r.index;
			i++;
		}
		return e.length;
	}
	handlePending(e) {
		let t = this.pending, n = this.dev.ios;
		if (t.kind === "login") e === n.consolePassword ? this.pending = void 0 : ++t.tries >= 3 && (this.pending = void 0, this.write("% Bad passwords\n"), this.open());
		else if (t.kind === "enable") (n.enableSecret ? e === n.enableSecret : e === n.enablePassword) ? (this.pending = void 0, this.mode = "priv") : ++t.tries >= 3 && (this.pending = void 0, this.write("% Bad secrets\n\n"));
		else if (t.kind === "confirm") {
			this.pending = void 0;
			let n = e.trim() === "" || /^y/i.test(e.trim()) || /^confirm$/i.test(e.trim());
			t.action(n);
		} else if (t.kind === "filename") this.pending = void 0, t.action(e.trim() || t.def);
		else if (t.kind === "banner") {
			let n = e.indexOf(t.delim);
			n >= 0 ? (t.text.push(e.slice(0, n)), this.dev.ios.banner = t.text.join("\n").replace(/^\n+/, ""), this.pending = void 0) : t.text.push(e);
		}
	}
	remoteInput(e) {
		let t = this.remote;
		this.write(t.hidden ? "\n" : `${e}\n`), this.busy = !0, t.send(e, (e, n) => {
			if (!e) return this.write(`\n% Connection lost: ${n}\n`), this.remote = void 0, this.finish();
			this.write(e.out), e.closed && (this.write(`\n[Connection to ${t.ip} closed by foreign host]\n`), this.remote = void 0), this.finish();
		});
	}
	remoteTo(e, t, n) {
		this.busy = !0, this.resolveHost(e, (e) => {
			if (e) return this.connect(e, t, n);
			this.write("% Unrecognized host or address, or protocol not running.\n"), this.finish();
		});
	}
	connect(e, t, n) {
		let r = this.stack();
		this.write(t === "telnet" ? `Trying ${e} ...` : ""), this.busy = !0;
		let i = new Dt(r, e, t, n);
		this.abortFn = () => i.closed = !0, i.open((n, r) => {
			if (!i.closed || n) {
				if (!n) return this.write(t === "telnet" ? `\n% Connection ${r === "Connection refused" ? "refused by remote host" : "timed out; remote host not responding"}\n` : `\n% Connection ${r === "Connection refused" ? "refused by remote host" : "timed out"}\n`), this.finish();
				t === "telnet" && this.write(" Open\n"), this.write(n.out), n.closed ? this.write(`\n[Connection to ${e} closed by foreign host]\n`) : this.remote = i, this.finish();
			}
		});
	}
	stack() {
		return this.dev.stack;
	}
	get router() {
		return this.dev instanceof L ? this.dev : void 0;
	}
	get sw() {
		return this.dev instanceof I ? this.dev : void 0;
	}
	commit() {
		let e = this.dev;
		e.applyConfig();
		for (let t of e.ports) t.link && e.net?.linkChanged(t.link);
	}
	resolveHost(e, t) {
		if (r(e)) return t(e);
		let n = this.router, i = n?.cfg.hosts ?? {}, a = Object.entries(i).find(([t]) => t.toLowerCase() === e.toLowerCase());
		if (a) return t(a[1]);
		if (this.write(`Translating "${e}"...domain server (${n?.cfg.nameServers[0] ?? "255.255.255.255"})\n`), !n?.cfg.nameServers.length || !this.dev.ios.domainLookup) return t(null);
		new ye(n.stack).resolve(e, n.cfg.nameServers[0], (e) => t(e));
	}
	ifExists(e) {
		let t = this.router;
		if (t) {
			if (/^Vlan\d+$/.test(e)) {
				let n = Number(e.slice(4));
				return n === 1 || !!t.fabric && n >= 2 && n <= 4094;
			}
			if (e.includes(".") && t.fabric?.port(e.split(".")[0])) return !1;
			if (/^Loopback\d+$/.test(e) || /^Tunnel\d+$/.test(e)) return !0;
			let n = e.split(".")[0];
			return !!t.port(n) && t.port(n).media !== "console";
		}
		let n = this.sw;
		if (/^Vlan\d+$/.test(e)) return Number(e.slice(4)) >= 1 && Number(e.slice(4)) <= 4094;
		if (/^Port-channel([1-9]|[1-3][0-9]|4[0-8])$/.test(e)) return !0;
		let r = n.port(e);
		return !!r && r.media !== "console";
	}
	canonicalIf(e) {
		let t = this.dev, n = e.split(".")[0], r = t.port(n) ?? t.port(t.importedPorts.get(n) ?? n);
		return r ? r.name + (e.includes(".") ? "." + e.split(".")[1] : "") : e;
	}
	parseRange(e) {
		let t = [];
		for (let n of e.split(",")) {
			let e = n.trim().replace(/\s*-\s*/g, "-"), r = e.match(/^([a-zA-Z-]+\s*[\d/]*\/)(\d+)(?:-(\d+))?$/) ?? e.match(/^([a-zA-Z-]+\s*)(\d+)(?:-(\d+))?$/);
			if (!r) return null;
			let i = Number(r[2]), a = r[3] === void 0 ? i : Number(r[3]);
			for (let e = i; e <= a; e++) {
				let n = Ct((r[1] + e).replace(/\s+/g, ""));
				if (!n) return null;
				let i = this.canonicalIf(n);
				if (!this.ifExists(i)) return null;
				t.push(i);
			}
		}
		return t;
	}
	pwArg(e) {
		let t = e.pw;
		return e.enc === "7" ? At(t) ?? t : t;
	}
	def(e) {
		for (let t of Array.isArray(e.syntax) ? e.syntax : [e.syntax]) this.commands.push({
			tokens: xt(t, e.help),
			cmd: e
		});
	}
	register() {
		let e = () => !!this.router, t = () => !!this.sw, n = () => this.sw ?? this.router?.fabric, a = () => !!n(), l = (e, t = () => !0) => {
			t() && this.def(e);
		}, d = {
			show: "Show running system information",
			ip: "IP information",
			interface: "Select an interface to configure",
			no: "Negate a command or set its defaults",
			exit: "Exit from configuration mode",
			end: "Exit to privileged EXEC mode"
		};
		l({
			modes: ["user"],
			syntax: "enable",
			help: { enable: "Turn on privileged commands" },
			run: () => {
				let e = this.dev.ios;
				e.enableSecret || e.enablePassword ? this.pending = {
					kind: "enable",
					tries: 0
				} : this.vty ? this.write("% No password set\n") : this.mode = "priv";
			}
		}), l({
			modes: ["priv"],
			syntax: "disable",
			help: { disable: "Turn off privileged commands" },
			run: () => this.mode = "user"
		}), l({
			modes: ["user", "priv"],
			syntax: [
				"exit",
				"logout",
				"quit"
			],
			help: {
				exit: "Exit from the EXEC",
				logout: "Exit from the EXEC",
				quit: "Exit from the EXEC"
			},
			run: () => {
				this.closed = !0, this.mode = "user", this.vty || (this.write(`\n${this.hostname} con0 is now available\n\n\n\n\n\nPress RETURN to get started.\n\n\n`), this.open());
			}
		}), l({
			modes: ["priv"],
			syntax: ["configure terminal", "configure"],
			help: {
				configure: "Enter configuration mode",
				terminal: "Configure from the terminal"
			},
			run: () => {
				this.mode = "config", this.write("Enter configuration commands, one per line.  End with CNTL/Z.\n");
			}
		}), l({
			modes: ["user", "priv"],
			syntax: [
				"terminal length <n:num:0-512>",
				"terminal no monitor",
				"terminal monitor",
				"terminal width <n:num:0-512>"
			],
			help: {
				terminal: "Set terminal line parameters",
				length: "Set number of lines on a screen"
			},
			run: () => {}
		}), l({
			modes: ["user", "priv"],
			syntax: [
				"ping <host:word>",
				"ping <host:word> repeat <n:num:1-1000>",
				"ping <host:word> size <size:num:36-18024>",
				"ping <host:word> source <src:word>",
				"ping <host:word> timeout <t:num:0-3600>",
				"ping <host:word> repeat <n:num:1-1000> size <size:num:36-18024>",
				"ping <host:word> size <size:num:36-18024> df-bit"
			],
			help: {
				"df-bit": "set DF bit in IP header",
				ping: "Send echo messages",
				repeat: "specify repeat count",
				source: "specify source address or name",
				size: "specify datagram size"
			},
			run: (e) => this.ping(e)
		}), l({
			modes: ["user", "priv"],
			syntax: ["traceroute <host:word>", "tracert <host:word>"],
			help: { traceroute: "Trace route to destination" },
			run: (e) => this.traceroute(e.host)
		}), l({
			modes: ["user", "priv"],
			syntax: "telnet <host:word>",
			help: { telnet: "Open a telnet connection" },
			run: (e) => this.remoteTo(e.host, "telnet")
		}), l({
			modes: ["user", "priv"],
			syntax: ["ssh -l <user:word> <host:word>", "ssh -v 2 -l <user:word> <host:word>"],
			help: { ssh: "Open a secure shell client connection" },
			run: (e) => this.remoteTo(e.host, "ssh", e.user)
		}), l({
			modes: ["priv"],
			syntax: [
				"copy running-config startup-config",
				"write memory",
				"write",
				"copy run start"
			],
			help: {
				copy: "Copy from one file to another",
				write: "Write running configuration to memory",
				"running-config": "Copy from current system configuration",
				"startup-config": "Copy to startup configuration"
			},
			run: (e) => {
				this.dev.saveStartup(), this.write("Building configuration...\n[OK]\n");
			}
		}), l({
			modes: ["priv"],
			syntax: ["copy startup-config running-config"],
			run: () => {
				if (!this.dev.startup) return this.write("%% Non-volatile configuration memory is not present\n");
				this.dev.loadRunning(structuredClone(this.dev.startup)), this.write(`Destination filename [running-config]? \n${JSON.stringify(this.dev.startup).length} bytes copied in 0.416 secs\n`);
			}
		}), l({
			modes: ["priv"],
			syntax: [
				"erase startup-config",
				"write erase",
				"erase nvram:"
			],
			help: { erase: "Erase a filesystem" },
			run: () => {
				this.pending = {
					kind: "confirm",
					prompt: "Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]",
					action: (e) => {
						e && (this.dev.eraseStartup(), this.write("[OK]\nErase of nvram: complete\n"), this.dev.log("%SYS-7-NV_BLOCK_INIT: Initialized the geometry of nvram"));
					}
				};
			}
		}), l({
			modes: ["priv"],
			syntax: "reload",
			help: { reload: "Halt and perform a cold restart" },
			run: () => {
				this.pending = {
					kind: "confirm",
					prompt: "Proceed with reload? [confirm]",
					action: (e) => {
						e && (this.write("\nSystem Bootstrap, Version 1.0\nInitializing memory...\n\nRestarting system.\n\n"), this.dev.reload(), this.mode = "user", this.ctx = { ifaces: [] }, this.write(`\n${this.dev.model} processor with 512K bytes of memory.\n\nPress RETURN to get started!\n\n`), this.open());
					}
				};
			}
		}), l({
			modes: ["priv"],
			syntax: [
				"clear arp-cache",
				"clear ip arp",
				"clear arp"
			],
			help: { clear: "Reset functions" },
			run: () => this.stack().clearArp()
		}), l({
			modes: ["priv"],
			syntax: [
				"clear mac address-table dynamic",
				"clear mac-address-table dynamic",
				"clear mac address-table"
			],
			run: () => this.sw?.clearMacTable()
		}, t), l({
			modes: ["priv"],
			syntax: ["clear ip nat translation *", "clear ip nat translations *"],
			run: () => this.router?.clearNat()
		}, e), l({
			modes: ["priv"],
			syntax: [
				"clear ip route *",
				"clear ip ospf process",
				"clear ip eigrp neighbors"
			],
			run: () => {
				let e = this.dev;
				e.routing.stop(), e.routing.start();
			}
		}), l({
			modes: ["priv"],
			syntax: [
				"clear counters",
				"clear access-list counters",
				"clear counters <if:if>"
			],
			help: { counters: "Clear counters on one or all interfaces" },
			run: (e) => {
				if (/access-list/.test(this.lastLine)) {
					for (let e of Object.values(this.dev.cfg.acls)) for (let t of e.entries) t.matches = 0;
					return;
				}
				let t = e.if ? this.dev.port(this.canonicalIf(e.if)) : void 0;
				if (e.if && !t) return this.write("% Invalid interface\n");
				let n = this.sw ? [...this.sw.ports, ...this.sw.channels.values()] : this.dev.ports;
				for (let e of n) t && e !== t || (e.stats = ne(this.dev.net?.time ?? 0));
				if (!e.if) for (let e of Object.values(this.dev.cfg.acls)) for (let t of e.entries) t.matches = 0;
			}
		}), l({
			modes: ["priv"],
			syntax: ["clock set <t:line>"],
			help: { clock: "Manage the system clock" },
			run: (e) => {
				let t = Date.parse(e.t.replace(/(\d{1,2}):(\d{2}):(\d{2}) (\d{1,2}) ([a-z]+) (\d{4})/i, "$5 $4 $6 $1:$2:$3"));
				if (isNaN(t)) return this.write("% Invalid input detected.\n");
				this.dev.ios.clockOffsetMs = t - Date.now();
			}
		}), l({
			modes: ["priv"],
			syntax: [
				"debug <what:line>",
				"undebug all",
				"no debug all"
			],
			help: { debug: "Debugging functions" },
			run: () => this.write("Debugging output is shown in Simulation mode's event list.\n")
		});
		let f = (e, t, n = () => !0, r = ["user", "priv"]) => l({
			modes: r,
			syntax: (Array.isArray(e) ? e : [e]).map((e) => `show ${e}`),
			help: jn,
			run: (e) => {
				let n = t(e);
				n && this.write(n.endsWith("\n") ? n : n + "\n");
			}
		}, n);
		f(["running-config", "run"], () => vn(this.dev), () => !0, ["priv"]), f("running-config interface <if:if>", (e) => Tn(vn(this.dev), this.canonicalIf(e.if)), () => !0, ["priv"]), f(["startup-config", "start"], () => this.dev.startup ? En(this.dev) : "startup-config is not present", () => !0, ["priv"]), f("version", () => Ft(this.dev)), f("ip interface brief", () => zt(this.dev)), f(["interfaces", "interface"], () => Bt(this.dev)), f(["interfaces <if:if>", "interface <if:if>"], (e) => Bt(this.dev, this.canonicalIf(e.if))), f(["ip route", "ip route {connected|static|rip|ospf|eigrp}"], (e) => Ht(this.dev, e._lit)), f(["arp", "ip arp"], () => Wt(this.dev)), f(["cdp neighbors", "lldp neighbors"], () => Xt(this.dev)), f([
			"cdp neighbors detail",
			"lldp neighbors detail",
			"cdp entry *"
		], () => Xt(this.dev, !0)), f("cdp", () => this.dev.ios.cdp ? "Global CDP information:\n	Sending CDP packets every 60 seconds\n	Sending a holdtime value of 180 seconds\n	Sending CDPv2 advertisements is  enabled" : "% CDP is not enabled"), f("clock", () => `*${new Date(Date.now() + this.dev.ios.clockOffsetMs).toUTCString().replace("GMT", "UTC")}`), f("history", () => this.history.map((e) => `  ${e}`).join("\n")), f([
			"access-lists",
			"ip access-lists",
			"access-lists <n:word>"
		], (e) => Zt(this.dev, e.n)), f("ip protocols", () => on(this.dev)), f("ip ospf neighbor", () => nn(this.dev)), f("ip ospf database", () => rn(this.dev)), f("ip ospf", () => this.dev.cfg.routing.ospf ? ` Routing Process "ospf ${this.dev.cfg.routing.ospf.pid}" with ID ${this.dev.routing.routerId()}` : "%OSPF: No router process is configured"), f(["ip eigrp neighbors", "ip eigrp neighbor"], () => an(this.dev)), f("ip rip database", () => this.dev.stack.routingTable().filter((e) => e.code === "R" || e.code === "C").map((e) => `${e.network}/${e.prefix}    ${e.code === "C" ? "directly connected, " + e.iface : `[${e.metric}] via ${e.nextHop}, ${e.iface}`}`).join("\n")), f(["standby brief", "standby"], () => {
			let e = (this.router ?? this.sw).standby.rows(), t = (this.router ?? this.sw).standby.diagnostics().map((e) => [
				e.name,
				e.group,
				e.issue
			].join(" "));
			return [
				"Interface Grp Pri P State Active Standby Virtual IP",
				...e.map((e) => [
					e.name,
					e.group,
					e.priority,
					e.preempt ? "P" : "-",
					e.role,
					e.active === e.ip ? "local" : e.active ?? "unknown",
					e.standby === e.ip ? "local" : e.standby ?? "unknown",
					e.vip
				].join(" ")),
				...t
			].join("\n");
		}, () => e() || !!this.sw?.layer3), f("ip dhcp snooping", () => Qt(this.sw), t), f("ip dhcp snooping binding", () => $t(this.sw), t), f("ip dhcp snooping statistics", () => {
			let e = this.sw.snooping;
			return "Packets forwarded: " + e.forwarded + "\nPackets dropped: " + e.dropped;
		}, t), f(["ip dhcp binding"], () => en(this.dev)), f(["ip dhcp pool"], () => {
			let e = this.router ?? this.sw;
			return e.dhcpServer.expire(), e.cfg.dhcpPools.map((t) => `Pool ${t.name} :\n Utilization mark (high/low)    : 100 / 0\n Subnet size (first/next)       : 0 / 0\n Total addresses                : ${2 ** (32 - s(t.mask)) - 2}\n Leased addresses               : ${[...e.dhcpServer.bindings.values()].filter((e) => e.pool === t.name).length}\n Excluded addresses             : ${e.cfg.dhcpExcluded.length}\n Pending event                  : none`).join("\n\n");
		}, () => e() || !!this.sw?.layer3), f(["ip nat translations", "ip nat translation"], () => tn(this.router), e), f("ip nat statistics", () => {
			let e = this.router, t = Object.entries(e.cfg.interfaces).filter(([, e]) => e.nat === "inside").map(([e]) => e), n = Object.entries(e.cfg.interfaces).filter(([, e]) => e.nat === "outside").map(([e]) => e);
			return `Total translations: ${e.natTable.length} (${e.cfg.nat.statics.length} static, ${e.natTable.filter((e) => !e.static).length} dynamic, ${e.natTable.filter((e) => e.insideGlobalPort !== void 0).length} extended)\nOutside Interfaces: ${n.join(", ")}\nInside Interfaces: ${t.join(", ")}`;
		}, e), f([
			"mac address-table",
			"mac-address-table",
			"mac address-table dynamic"
		], () => Gt(n()), a), f(["vlan brief", "vlan"], (e) => Kt(n(), (e._lit, !0)), a), f(["interfaces trunk"], () => qt(n()), a), f(["interfaces status"], () => un(this.sw), t), f(["interfaces counters errors", "interfaces counters"], () => ln(this.dev), t), f(["system mtu"], () => `Global Ethernet MTU is ${this.sw.cfg.mtu ?? 1500} bytes.`, t), f("etherchannel summary", () => Jt(this.sw), t), f(["spanning-tree", "spanning-tree vlan <v:num:1-4094>"], () => Yt(n()), a), f(["port-security", "port-security interface <if:if>"], (e) => sn(this.sw, e.if ? this.canonicalIf(e.if) : void 0), t), f(["port-security address"], () => {
			let e = this.sw, t = [
				"		Secure Mac Address Table",
				"-------------------------------------------------------------------",
				"Vlan	Mac Address	Type			Ports	Remaining Age",
				"----	-----------	----			-----	-------------"
			];
			for (let n of e.ports) {
				let r = e.cfg.ports[n.name];
				if (r?.security.enabled) for (let e of r.security.macs) t.push(`${r.accessVlan}\t${y(e)}\t${r.security.sticky ? "SecureSticky" : "DynamicConfigured"}\t${n.short}\t-`);
			}
			return t.join("\n");
		}, t), f(["ip ssh"], () => this.dev.ios.sshKeyBits ? "SSH Enabled - version 2.0\nAuthentication timeout: 120 secs; Authentication retries: 3" : "SSH Disabled - version 1.99\n%Please create RSA keys (of atleast 768 bits size) to enable SSH v2."), f("users", () => "    Line       User       Host(s)              Idle       Location\n*  0 con 0                idle                 00:00:00"), f(["flash", "flash:"], () => "Directory of flash:/\n\n    1  -rw-     33591768          <no date>  opl-universal-1.0.bin\n\n64016384 bytes total (30424616 bytes free)"), f("logging", () => `Syslog logging: enabled\n    Console logging: level debugging\n    Logging to: ${this.dev.ios.logging.host ?? "none"}\n\nLog Buffer:\n${this.dev.consoleLog.slice(-50).map((e) => e.text).join("\n")}`), l({
			modes: bn,
			syntax: "end",
			help: { end: d.end },
			run: () => this.toPriv()
		}), l({
			modes: ["config"],
			syntax: "exit",
			help: { exit: d.exit },
			run: () => this.toPriv()
		}), l({
			modes: xn,
			syntax: "exit",
			help: { exit: "Exit from current mode" },
			run: () => {
				this.mode = "config", this.ctx = { ifaces: [] };
			}
		}), l({
			modes: ["config"],
			syntax: "hostname <name:word>",
			help: { hostname: "Set system's network name" },
			run: (e) => {
				if (!/^[a-zA-Z][\w-]{0,62}$/.test(e.name)) return this.write("% Hostname contains one or more illegal characters.\n");
				this.dev.cfg.hostname = e.name, this.dev.hostname = e.name;
			}
		}), l({
			modes: ["config"],
			syntax: ["enable secret <pw:word>", "enable secret {0|5} <pw:word>"],
			no: !0,
			help: {
				enable: "Modify enable password parameters",
				secret: "Assign the privileged level secret"
			},
			run: (e, t) => {
				this.dev.ios.enableSecret = t ? void 0 : e.pw;
			}
		}), l({
			modes: ["config"],
			syntax: ["enable password <pw:word>", "enable password <enc:num:7-7> <pw:word>"],
			no: !0,
			help: { password: "Assign the privileged level password" },
			run: (e, t) => {
				this.dev.ios.enablePassword = t ? void 0 : this.pwArg(e);
			}
		}), l({
			modes: ["config"],
			syntax: "service password-encryption",
			no: !0,
			help: {
				service: "Modify use of network based services",
				"password-encryption": "Encrypt system passwords"
			},
			run: (e, t) => this.dev.ios.passwordEncryption = !t
		}), l({
			modes: ["config"],
			syntax: ["service timestamps <x:line>", "service <x:word>"],
			no: !0,
			hidden: !0,
			run: () => {}
		}), l({
			modes: ["config"],
			syntax: "banner motd <text:line>",
			no: !0,
			help: {
				banner: "Define a login banner",
				motd: "Set Message of the Day banner"
			},
			run: (e, t) => {
				if (t) return void (this.dev.ios.banner = void 0);
				let n = e.text[0], r = e.text.slice(1), i = r.indexOf(n);
				i >= 0 ? this.dev.ios.banner = r.slice(0, i) : (this.write(`Enter TEXT message.  End with the character '${n}'.\n`), this.pending = {
					kind: "banner",
					delim: n,
					text: [r]
				});
			}
		}), l({
			modes: ["config"],
			syntax: ["ip domain-name <name:word>", "ip domain name <name:word>"],
			no: !0,
			help: { "domain-name": "Define the default domain name" },
			run: (e, t) => this.dev.ios.domainName = t ? void 0 : e.name
		}), l({
			modes: ["config"],
			syntax: ["ip domain-lookup", "ip domain lookup"],
			no: !0,
			help: { "domain-lookup": "Enable IP Domain Name System hostname translation" },
			run: (e, t) => this.dev.ios.domainLookup = !t
		}), l({
			modes: ["config"],
			syntax: [
				"username <name:word> secret <pw:word>",
				"username <name:word> password <pw:word>",
				"username <name:word> privilege <lvl:num:0-15> secret <pw:word>",
				"username <name:word> privilege <lvl:num:0-15> password <pw:word>"
			],
			no: !0,
			help: { username: "Establish User Name Authentication" },
			run: (e, t) => {
				let n = this.dev.ios;
				n.users = n.users.filter((t) => t.name !== e.name), t || n.users.push({
					name: e.name,
					secret: e.pw,
					privilege: Number(e.lvl ?? 1)
				});
			}
		}), l({
			modes: ["config"],
			syntax: [
				"crypto key generate rsa",
				"crypto key generate rsa modulus <bits:num:360-4096>",
				"crypto key generate rsa general-keys modulus <bits:num:360-4096>"
			],
			help: { crypto: "Encryption module" },
			run: (e) => {
				if (!this.dev.ios.domainName) return this.write("% Please define a domain-name first.\n");
				let t = Number(e.bits ?? 1024);
				this.write(`The name for the keys will be: ${this.hostname}.${this.dev.ios.domainName}\n% The key modulus size is ${t} bits\n% Generating ${t} bit RSA keys, keys will be non-exportable...[OK]\n`), this.dev.ios.sshKeyBits = t, this.dev.log("%SSH-5-ENABLED: SSH 1.99 has been enabled");
			}
		}), l({
			modes: ["config"],
			syntax: ["crypto key zeroize rsa"],
			run: () => this.dev.ios.sshKeyBits = 0
		}), l({
			modes: ["config"],
			syntax: [
				"ip ssh version <v:num:1-2>",
				"ip ssh time-out <t:num:1-120>",
				"ip ssh authentication-retries <n:num:0-5>"
			],
			no: !0,
			run: () => {}
		}), l({
			modes: ["config"],
			syntax: ["cdp run", "lldp run"],
			no: !0,
			help: {
				cdp: "Global CDP configuration subcommands",
				lldp: "Global LLDP configuration subcommands"
			},
			run: (e, t) => {
				this.dev.ios.cdp = !t, this.dev.ios.lldp = !t;
			}
		}), l({
			modes: ["config"],
			syntax: ["logging <ip:ip>", "logging host <ip:ip>"],
			no: !0,
			help: { logging: "Modify message logging facilities" },
			run: (e, t) => this.dev.ios.logging.host = t ? void 0 : e.ip
		}), l({
			modes: ["config"],
			syntax: "ipv6 cef",
			no: !0,
			run: (e, t) => {
				if (!t) return this.write("% Invalid input detected: IPv6 CEF is not emulated.\n");
				this.router.cfg.ipv6CefDisabled = !0;
			}
		}, e);
		let p = (e) => {
			let t = this.canonicalIf(e);
			if (!this.ifExists(t)) return this.write("%Invalid interface type and number\n");
			let n = this.router;
			if (n) n.ifCfg(t), n.applyConfig(), this.mode = t.includes(".") ? "subif" : "if", /^loopback/i.test(t) && !n.cfg.interfaces[t] && this.dev.log(`%LINK-5-CHANGED: Interface ${t}, changed state to up`);
			else {
				let e = this.sw;
				if (t.startsWith("Port-channel") && (e.portCfg(t), e.applyConfig()), /^Vlan\d+$/.test(t)) {
					let n = Number(t.slice(4));
					e.cfg.svis[n] || (e.cfg.svis[n] = {
						shutdown: !1,
						description: "",
						helpers: []
					}, e.applyConfig());
				}
				this.mode = "if";
			}
			this.ctx = { ifaces: [t] };
		};
		l({
			modes: ["config", ...V],
			syntax: "interface <if:if>",
			help: { interface: d.interface },
			no: !0,
			run: (e, t) => {
				if (t) {
					let t = this.canonicalIf(e.if), n = this.router;
					if (n && (t.includes(".") || /^Loopback/i.test(t))) delete n.cfg.interfaces[t], n.applyConfig();
					else if (this.sw && /^Port-channel\d+$/.test(t)) {
						let e = this.sw;
						for (let n of e.channels.get(Number(t.slice(12)))?.members ?? []) delete e.portCfg(n).channelGroup, delete e.portCfg(n).channelMode;
						delete e.cfg.ports[t], this.commit();
					} else this.sw && /^Vlan\d+$/.test(t) ? (delete this.sw.cfg.svis[Number(t.slice(4))], this.sw.applyConfig()) : this.write("% Removal of physical interfaces is not permitted\n");
				} else p(e.if);
			}
		}), l({
			modes: ["config", ...V],
			syntax: "interface range <spec:line>",
			help: { range: "interface range command" },
			run: (e) => {
				let t = this.parseRange(e.spec);
				if (!t || !t.length || t.some((e) => e.startsWith("Port-channel") && !this.sw?.port(e))) return this.write("% Invalid input detected.\n");
				this.mode = "range", this.ctx = { ifaces: t };
			}
		});
		let m = (e) => {
			for (let t of this.ctx.ifaces) e(t);
			this.commit();
		}, h = (e) => {
			let t = (this.router ?? this.sw).cfg;
			return t.standby ??= {}, t.standby[e] ??= {
				version: 1,
				groups: {}
			};
		}, g = () => e() || !!this.sw?.layer3;
		l({
			modes: V,
			syntax: "standby version <v:num:1-2>",
			no: !0,
			run: (e, t) => m((n) => {
				h(n).version = !t && e.v === "2" ? 2 : 1;
			})
		}, g), l({
			modes: V,
			syntax: [
				"ip <vip:ip>",
				"priority <prio:num:0-255>",
				"preempt",
				"timers <hello:num:1-254> <hold:num:2-255>",
				"track <track:if>",
				"track <track:if> <decrement:num:1-255>"
			].flatMap((e) => ["standby <gid:num:0-4095> " + e, "standby " + e]),
			no: !0,
			run: (e, t) => m((n) => {
				let r = h(n), i = Number(e.gid ?? 0);
				if (i > 255 && r.version === 1) return this.write("% Invalid version 1 group\n");
				let a = r.groups[i] ??= {};
				if (e.vip) a.ip = t ? void 0 : e.vip;
				else if (e.prio) a.priority = t ? void 0 : Number(e.prio);
				else if (e.track) De(a, this.canonicalIf(e.track), t ? void 0 : Number(e.decrement ?? 10));
				else if (e.hello) {
					if (+e.hold <= +e.hello) return this.write("% Invalid hold time\n");
					a.hello = t ? void 0 : +e.hello, a.hold = t ? void 0 : +e.hold;
				} else a.preempt = !t;
			})
		}, g), l({
			modes: V,
			syntax: "shutdown",
			no: !0,
			help: { shutdown: "Shutdown the selected interface" },
			run: (e, t) => m((e) => {
				let n = this.router;
				if (n) n.ifCfg(e).shutdown = !t;
				else {
					let n = this.sw;
					if (/^Vlan/.test(e)) n.cfg.svis[Number(e.slice(4))].shutdown = !t;
					else {
						let r = n.port(e);
						t && n.clearErrDisable(r), n.portCfg(r).shutdown = !t;
					}
				}
				/^Loopback|^Vlan/.test(e) && this.dev.log(`%LINK-5-CHANGED: Interface ${e}, changed state to ${t ? "up" : "administratively down"}`), (/^Vlan/.test(e) || e.includes(".")) && this.dev.log(`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${e}, changed state to ${t && this.sviOrSubUp(e) ? "up" : "down"}`);
			})
		}), l({
			modes: V,
			syntax: "description <text:line>",
			no: !0,
			help: { description: "Interface specific description" },
			run: (e, t) => m((n) => {
				let r = t ? "" : e.text, i = this.router;
				i ? i.ifCfg(n).description = r : /^Vlan/.test(n) ? this.sw.cfg.svis[Number(n.slice(4))].description = r : this.sw.portCfg(n).description = r;
			})
		}), l({
			modes: V,
			syntax: [
				"ip address <ip:ip> <mask:mask>",
				"ip address <ip:ip> <mask:mask> secondary",
				"ip address dhcp"
			],
			no: !0,
			help: {
				address: "Set the IP address of an interface",
				dhcp: "IP Address negotiated via DHCP"
			},
			run: (e, t) => {
				if (!t && e.ip && !c(e.mask)) return this.write("% Bad mask 0x" + e.mask + " for address " + e.ip + "\n");
				if (!t && e.ip && e.ip === u(e.ip, e.mask) && s(e.mask) < 31) return this.write(`Bad mask /${s(e.mask)} for address ${e.ip}\n`);
				if (!t && e.ip && this.router) {
					for (let [t, n] of Object.entries(this.router.cfg.interfaces)) if (!this.ctx.ifaces.includes(t) && n.ip && n.mask && (u(n.ip, n.mask) === u(e.ip, e.mask) || u(e.ip, n.mask) === u(n.ip, n.mask))) return this.write(`% ${u(e.ip, e.mask)} overlaps with ${t}\n`);
				}
				m((n) => {
					let r = this.router;
					if (r) {
						if (r.fabric?.port(n) && !t) throw Error("Invalid input detected: assign the IP to an SVI");
						let i = r.ifCfg(n);
						i.dhcpClient = !t && !e.ip, i.ip = t ? void 0 : e.ip, i.mask = t ? void 0 : e.mask;
					} else {
						let r = this.sw;
						if (/^Vlan/.test(n)) {
							let i = r.cfg.svis[Number(n.slice(4))];
							i.ip = t ? void 0 : e.ip, i.mask = t ? void 0 : e.mask;
						} else {
							let i = r.portCfg(n);
							if (!i.routed) throw Error("Invalid input detected: interface is a switchport. Use 'no switchport' first.");
							i.ip = t ? void 0 : e.ip, i.mask = t ? void 0 : e.mask;
						}
					}
				});
			}
		}), l({
			modes: V,
			syntax: "ip helper-address <ip:ip>",
			no: !0,
			help: { "helper-address": "Specify a destination address for UDP broadcasts" },
			run: (e, t) => m((n) => {
				let r = this.router ? this.router.ifCfg(n).helpers : this.sw.cfg.svis[Number(n.slice(4))]?.helpers;
				if (!r) throw Error("Helper addresses can be set on routed interfaces only");
				let i = r.indexOf(e.ip);
				t ? e.ip ? r.splice(i, +(i >= 0)) : r.length = 0 : i < 0 && r.push(e.ip);
			})
		}), l({
			modes: V,
			syntax: "ip access-group <acl:word> {in|out}",
			no: !0,
			help: { "access-group": "Specify access control for packets" },
			run: (e, t) => m((n) => {
				let r = this.router ? this.router.ifCfg(n) : this.sw.cfg.svis[Number(n.slice(4))];
				if (!r) throw Error("Access groups can be applied to routed interfaces only");
				this.lastLit("in", "out") === "out" ? r.aclOut = t ? void 0 : e.acl : r.aclIn = t ? void 0 : e.acl;
			})
		}), l({
			modes: V,
			syntax: "ip nat {inside|outside}",
			no: !0,
			help: {
				nat: "NAT interface commands",
				inside: "Inside interface for address translation",
				outside: "Outside interface for address translation"
			},
			run: (e, t) => m((e) => {
				let n = this.router.ifCfg(e);
				n.nat = t ? void 0 : this.lastLit("inside", "outside");
			})
		}, e);
		let _ = (e) => {
			if (this.router) return this.router.ifCfg(e);
			if (this.sw?.layer3) {
				if (e.startsWith("Vlan")) return this.sw.cfg.svis[Number(e.slice(4))];
				let t = this.sw.portCfg(e);
				if (t.routed) return t;
			}
			throw Error("Invalid input detected: a routed interface is required");
		};
		l({
			modes: V,
			syntax: ["ip ospf <pid:num:1-65535> area <area:num:0-4294967295>", "ip ospf <pid:num:1-65535> area <area:ip>"],
			no: !0,
			run: (e, t) => m((n) => {
				let r = _(n), a = (this.router ?? this.sw).cfg.routing, o = Number(e.pid), s = e.area?.includes(".") ? i(e.area) : Number(e.area);
				if (t) r.ospf?.pid === o && r.ospf?.area === s && delete r.ospf;
				else {
					if (a.ospf && a.ospf.pid !== o) throw Error("Invalid input detected: one OSPF process is supported");
					a.ospf ??= Be(o), r.ospf = {
						pid: o,
						area: s
					};
				}
			})
		}), l({
			modes: V,
			syntax: "ip ospf cost <c:num:1-65535>",
			no: !0,
			help: {
				ospf: "OSPF interface commands",
				cost: "Interface cost"
			},
			run: (e, t) => m((n) => {
				_(n).ospfCost = t ? void 0 : Number(e.c);
			})
		}), l({
			modes: V,
			syntax: "ip ospf hello-interval <n:num:1-65535>",
			no: !0,
			run: (e, t) => m((n) => {
				_(n).ospfHello = t ? void 0 : Number(e.n);
			})
		}), l({
			modes: V,
			syntax: "ip ospf dead-interval <n:num:1-65535>",
			no: !0,
			run: (e, t) => m((n) => {
				_(n).ospfDead = t ? void 0 : Number(e.n);
			})
		}), l({
			modes: V,
			syntax: [
				"ip proxy-arp",
				"ip redirects",
				"ip unreachables",
				"ip route-cache",
				"ip directed-broadcast",
				"ip mtu <n:num:68-1500>",
				"ip tcp adjust-mss <n:num:500-1460>"
			],
			no: !0,
			hidden: !0,
			run: () => {}
		}), l({
			modes: V,
			syntax: "mdix auto",
			no: !0,
			run: (e, t) => m((e) => {
				let n = this.dev.port(e);
				if (!this.sw || !n || n.media !== "copper" || e.startsWith("Port-channel")) throw Error("Invalid input detected: requires a copper switch interface");
				this.sw.portCfg(e).autoMdix = !t;
			})
		}, t), l({
			modes: V,
			syntax: [
				"speed {10|100|1000|auto}",
				"duplex {full|half|auto}",
				"negotiation auto",
				"cdp enable",
				"keepalive <n:num:0-32767>",
				"load-interval <n:num:30-600>"
			],
			no: !0,
			help: {
				speed: "Configure speed operation.",
				duplex: "Configure duplex operation."
			},
			run: (e, t) => m((n) => {
				let r = this.sw, i = e._lit;
				if (!i || /^(Vlan|Loopback|Serial|Tunnel)/.test(n) || n.includes(".")) return;
				let a = R(this.lastLine).filter((e) => e !== "no")[0] ?? "", o = a.startsWith("s"), s = a.startsWith("d"), c = this.dev.port(n);
				if (o && i === "1000" && c && c.speed < 1e3) throw Error("Invalid input detected: this interface does not support 1000 Mb/s");
				if (r) {
					let e = r.portCfg(n);
					o ? e.speed = t || i === "auto" ? "auto" : i : s && (e.duplex = t || i === "auto" ? "auto" : i);
				} else if (this.router) {
					let e = this.router.ifCfg(n);
					o ? e.speed = t || i === "auto" ? void 0 : Number(i) : s && (e.duplex = t || i === "auto" ? void 0 : i);
				}
			})
		}), l({
			modes: V,
			syntax: "mtu <n:num:64-9216>",
			no: !0,
			help: { mtu: "Set the interface Maximum Transmission Unit (MTU)" },
			run: (e, t) => m((n) => {
				if (!this.router) throw Error("Invalid input detected: on a switch use 'system mtu' in global configuration");
				this.router.ifCfg(n).mtu = t || Number(e.n) === 1500 ? void 0 : Number(e.n);
			})
		}, e), l({
			modes: ["config"],
			syntax: ["system mtu <n:num:1500-1998>", "system mtu jumbo <n:num:1500-9198>"],
			no: !0,
			help: {
				system: "System configuration",
				mtu: "Set the system MTU",
				jumbo: "Set jumbo frame MTU for Gigabit interfaces"
			},
			run: (e, t) => {
				let n = this.sw;
				n.cfg.mtu = t || Number(e.n) === 1500 ? void 0 : Number(e.n), this.commit(), this.write("\nChanges to the system MTU take effect immediately in OpenPacketLab (a real switch needs a reload).\n");
			}
		}, t), l({
			modes: V,
			syntax: "bandwidth <kbps:num:1-10000000>",
			no: !0,
			help: { bandwidth: "Set bandwidth informational parameter" },
			run: (e, t) => m((n) => {
				_(n).bandwidth = t ? void 0 : Number(e.kbps);
			})
		}), l({
			modes: V,
			syntax: ["clock rate <rate:num:300-8000000>", "clockrate <rate:num:300-8000000>"],
			no: !0,
			help: {
				clock: "Configure serial interface clock",
				rate: "Configure serial interface clock speed"
			},
			run: (e, t) => m((n) => {
				if (!n.startsWith("Serial")) throw Error("Invalid input detected: clock rate applies to serial interfaces");
				let r = this.router, i = r.port(n);
				i?.link && !r.isDce(i) && !t && this.write("This command applies only to DCE interfaces\n"), r.ifCfg(n).clockRate = t ? void 0 : Number(e.rate);
			})
		}, e), l({
			modes: V,
			syntax: [
				"encapsulation {ppp|hdlc}",
				"encapsulation dot1q <vlan:num:1-4094>",
				"encapsulation dot1q <vlan:num:1-4094> native"
			],
			no: !0,
			help: {
				encapsulation: "Set encapsulation type for an interface",
				dot1q: "IEEE 802.1Q Virtual LAN",
				ppp: "Point-to-Point protocol",
				hdlc: "Serial HDLC synchronous"
			},
			run: (e, t) => {
				let n = this.router;
				m((r) => {
					let i = n.ifCfg(r);
					if (e.vlan) {
						if (!r.includes(".")) throw Error("Configuring IEEE 802.1Q encapsulation on the main interface is not supported; use a subinterface");
						i.dot1q = t ? void 0 : Number(e.vlan), i.native = !t && /native\s*$/i.test(this.history[this.history.length - 1] ?? "");
					} else {
						if (!r.startsWith("Serial")) throw Error("Invalid input detected: encapsulation ppp/hdlc applies to serial interfaces");
						i.encapsulation = t ? void 0 : this.lastLit("ppp", "hdlc");
					}
				});
			}
		}, e), l({
			modes: V,
			syntax: ["ppp authentication {chap|pap}", "ppp pap sent-username <x:line>"],
			no: !0,
			hidden: !0,
			run: () => {}
		}, e), l({
			modes: ["if", "subif"],
			syntax: "mac-address <mac:mac>",
			no: !0,
			help: { "mac-address": "Manually set interface MAC address" },
			run: (e, t) => {
				let n = t ? void 0 : v(e.mac);
				if (n && (n === "00:00:00:00:00:00" || parseInt(n.slice(0, 2), 16) & 1)) throw Error("Invalid MAC address: use a nonzero unicast address");
				let r = this.router ?? this.sw, i = this.ctx.ifaces[0];
				if (r instanceof L) r.setInterfaceMac(i, n);
				else {
					let e = i.startsWith("Vlan") && r.cfg.svis[Number(i.slice(4))];
					if (!e) throw Error("Invalid input detected: VLAN interface required");
					e.mac = n;
				}
				this.commit();
				for (let e of r.l3Interfaces()) (e.name === i || e.name.startsWith(i + ".")) && r.stack.gratuitousArp(e);
			}
		});
		let b = (e) => m((t) => {
			if (/^Vlan/.test(t) || this.router && !n()?.port(t)) throw Error("Invalid input detected: not a switchport");
			let r = n(), i = r.portCfg(t);
			if (e(i, t), t.startsWith("Port-channel")) {
				i.channelInherited = !1;
				for (let n of r.channels.get(Number(t.slice(12)))?.members ?? []) e(r.portCfg(n), n.name);
			}
		});
		l({
			modes: V,
			syntax: "switchport mode {access|trunk}",
			no: !0,
			help: {
				switchport: "Set switching mode characteristics",
				mode: "Set trunking mode of the interface",
				access: "Set trunking mode to ACCESS unconditionally",
				trunk: "Set trunking mode to TRUNK unconditionally"
			},
			run: (e, t) => b((e) => {
				e.mode = t ? "dynamic" : this.lastLit("access", "trunk");
			})
		}, a), l({
			modes: V,
			syntax: ["switchport mode dynamic {auto|desirable}"],
			run: () => b((e) => e.mode = "dynamic")
		}, a), l({
			modes: V,
			syntax: ["switchport nonegotiate", "switchport trunk encapsulation dot1q"],
			no: !0,
			run: () => {}
		}, a), l({
			modes: V,
			syntax: "switchport access vlan <vlan:num:1-4094>",
			no: !0,
			help: {
				access: "Set access mode characteristics of the interface",
				vlan: "Set VLAN when interface is in access mode"
			},
			run: (e, t) => b((r) => {
				let i = t ? 1 : Number(e.vlan);
				i in n().cfg.vlans || (n().cfg.vlans[i] = yn(i), this.write(`% Access VLAN does not exist. Creating vlan ${i}\n`)), r.accessVlan = i;
			})
		}, a), l({
			modes: V,
			syntax: "switchport voice vlan <vlan:num:1-4094>",
			no: !0,
			run: (e, t) => b((n) => n.voiceVlan = t ? void 0 : Number(e.vlan))
		}, a), l({
			modes: V,
			syntax: "switchport trunk native vlan <vlan:num:1-4094>",
			no: !0,
			help: {
				trunk: "Set trunking characteristics of the interface",
				native: "Set trunking native characteristics when interface is in trunking mode"
			},
			run: (e, t) => b((n) => n.nativeVlan = t ? 1 : Number(e.vlan))
		}, a), l({
			modes: V,
			syntax: [
				"switchport trunk allowed vlan <list:vlans>",
				"switchport trunk allowed vlan add <list:vlans>",
				"switchport trunk allowed vlan remove <list:vlans>",
				"switchport trunk allowed vlan except <list:vlans>",
				"switchport trunk allowed vlan all",
				"switchport trunk allowed vlan none"
			],
			no: !0,
			help: { allowed: "Set allowed VLAN characteristics when interface is in trunking mode" },
			run: (e, t) => b((r) => {
				let i = this.history[this.history.length - 1] ?? "";
				Object.keys(n().cfg.vlans).map(Number);
				let a = r.allowed === "all" ? [...Array(4094)].map((e, t) => t + 1) : r.allowed;
				if (t || / all\s*$/.test(i)) return void (r.allowed = "all");
				if (/ none\s*$/.test(i)) return void (r.allowed = []);
				let o = Et(e.list);
				r.allowed = / add /.test(i) ? [.../* @__PURE__ */ new Set([...a, ...o])].sort((e, t) => e - t) : / remove /.test(i) ? a.filter((e) => !o.includes(e)) : / except /.test(i) ? [...Array(4094)].map((e, t) => t + 1).filter((e) => !o.includes(e)) : o, Array.isArray(r.allowed) && r.allowed.length >= 4094 && (r.allowed = "all");
			})
		}, a), l({
			modes: V,
			syntax: "switchport",
			no: !0,
			help: { switchport: "Set switching mode characteristics" },
			run: (e, t) => b((e) => {
				if (!this.sw.layer3 && t) throw Error("Invalid input detected: this switch does not support routed ports");
				e.routed = t, t || (e.ip = void 0, e.mask = void 0);
			})
		}, t), l({
			modes: V,
			syntax: [
				"switchport port-security",
				"switchport port-security maximum <n:num:1-132>",
				"switchport port-security violation {shutdown|restrict|protect}",
				"switchport port-security mac-address sticky",
				"switchport port-security mac-address sticky <mac:mac>",
				"switchport port-security mac-address <mac:mac>",
				"switchport port-security aging time <t:num:0-1440>"
			],
			no: !0,
			help: {
				"port-security": "Security related command",
				maximum: "Max secure addresses",
				violation: "Security violation mode",
				"mac-address": "Secure mac address",
				sticky: "Configure dynamic secure addresses as sticky"
			},
			run: (e, t) => b((n, r) => {
				let i = (this.history[this.history.length - 1] ?? "").toLowerCase();
				if (n.mode !== "access" && !t) throw Error(`Command rejected: ${r} is a dynamic port.`);
				if (/max/.test(i)) n.security.max = t ? 1 : Number(e.n);
				else if (/viol/.test(i)) n.security.violation = t ? "shutdown" : this.lastLit("shutdown", "restrict", "protect");
				else if (/sticky/.test(i)) n.security.sticky = !t, e.mac && n.security.macs.push(v(e.mac));
				else if (e.mac) {
					let r = v(e.mac);
					n.security.macs = t ? n.security.macs.filter((e) => e !== r) : [.../* @__PURE__ */ new Set([...n.security.macs, r])];
				} else /aging/.test(i) || (n.security.enabled = !t);
			})
		}, t), l({
			modes: V,
			syntax: [
				"spanning-tree portfast",
				"spanning-tree portfast edge",
				"spanning-tree portfast trunk"
			],
			no: !0,
			help: {
				"spanning-tree": "Spanning Tree Subsystem",
				portfast: "Enable an interface to move directly to forwarding on link up"
			},
			run: (e, t) => {
				b((e) => e.portfast = !t), t || this.write("%Warning: portfast should only be enabled on ports connected to a single\n host. Connecting hubs, concentrators, switches, bridges, etc... to this\n interface  when portfast is enabled, can cause temporary bridging loops.\n Use with CAUTION\n\n");
			}
		}, t), l({
			modes: V,
			syntax: ["spanning-tree bpduguard enable", "spanning-tree bpduguard disable"],
			no: !0,
			help: { bpduguard: "Don't accept BPDUs on this interface" },
			run: (e, t) => b((e) => e.bpduguard = !t && this.lastLit("enable", "disable") === "enable")
		}, t), l({
			modes: V,
			syntax: ["spanning-tree cost <c:num:1-200000000>", "spanning-tree vlan <v:vlans> cost <c:num:1-200000000>"],
			no: !0,
			run: (e, t) => b((n) => n.stpCost = t ? void 0 : Number(e.c))
		}, t), l({
			modes: V,
			syntax: [
				"channel-group <g:num:1-48> mode {active|passive|on|auto|desirable}",
				"channel-group <g:num:1-48>",
				"channel-group"
			],
			no: !0,
			help: { "channel-group": "EtherChannel member configuration" },
			run: (e, t) => b((n, r) => {
				if (r.startsWith("Port-channel")) throw Error("Invalid input detected: a channel cannot be a member");
				if (t) e.g && n.channelGroup !== Number(e.g) || (delete n.channelGroup, delete n.channelMode);
				else {
					if (!e.g || !e._lit) throw Error("Incomplete command: specify channel group and mode");
					n.channelGroup = Number(e.g), n.channelMode = e._lit;
				}
			})
		}, t), l({
			modes: ["config"],
			syntax: ["lacp system-priority <pr:num:1-65535>", "lacp system-priority"],
			no: !0,
			run: (e, t) => {
				if (!t && !e.pr) throw Error("Incomplete command: specify LACP system priority");
				this.sw.cfg.lacpPriority = t ? void 0 : Number(e.pr), this.commit();
			}
		}, t), l({
			modes: V,
			syntax: ["lacp port-priority <pr:num:1-65535>", "lacp port-priority"],
			no: !0,
			run: (e, t) => b((n, r) => {
				if (r.startsWith("Port-channel")) throw Error("Invalid input detected: select a physical port");
				if (!t && !e.pr) throw Error("Incomplete command: specify LACP port priority");
				n.lacpPriority = t ? void 0 : Number(e.pr);
			})
		}, t), l({
			modes: ["config"],
			syntax: [
				"ip route <net:ip> <mask:mask> <hop:ip>",
				"ip route <net:ip> <mask:mask> <hop:ip> <ad:num:1-255>",
				"ip route <net:ip> <mask:mask> <if:if>",
				"ip route <net:ip> <mask:mask> <if:if> <ad:num:1-255>",
				"ip route <net:ip> <mask:mask> <if:if> <hop:ip>"
			],
			no: !0,
			help: { route: "Establish static routes" },
			run: (e, t) => {
				let n = this.dev;
				if (this.sw && !this.sw.layer3) return this.write("% Invalid input detected: this switch does not route. Use ip default-gateway.\n");
				let r = n.cfg.routes, i = e.net && e.mask ? u(e.net, e.mask) : e.net, a = e.if ? this.canonicalIf(e.if) : void 0, o = (t) => t.network === i && t.mask === e.mask && (!e.hop || t.nextHop === e.hop) && (!a || t.iface === a);
				if (t) n.cfg.routes = r.filter((e) => !o(e));
				else {
					if (e.net !== i && this.write("%Inconsistent address and mask\n"), e.net !== i) return;
					n.cfg.routes = r.filter((e) => !o(e)), n.cfg.routes.push({
						network: i,
						mask: e.mask,
						nextHop: e.hop,
						iface: a,
						ad: Number(e.ad ?? 1)
					});
				}
				this.commit();
			}
		}, () => e() || !!this.sw?.layer3), l({
			modes: ["config"],
			syntax: "ip routing",
			no: !0,
			help: { routing: "Enable IP routing" },
			run: (e, t) => {
				let n = this.dev;
				n.cfg.ipRouting = !t, this.commit();
			}
		}, () => e() || !!this.sw?.layer3), l({
			modes: ["config"],
			syntax: "ip default-gateway <ip:ip>",
			no: !0,
			help: { "default-gateway": "Specify default gateway (if not routing IP)" },
			run: (e, t) => {
				this.sw && (this.sw.cfg.defaultGateway = t ? void 0 : e.ip), this.commit();
			}
		}, t), l({
			modes: ["config"],
			syntax: [
				"ip classless",
				"ip cef",
				"ipv6 unicast-routing",
				"ip subnet-zero",
				"ip http server",
				"no ip http server",
				"ip flow-export version <v:num:1-9>"
			],
			no: !0,
			hidden: !0,
			run: () => {}
		}), l({
			modes: ["config"],
			syntax: "ip name-server <ip:ip>",
			no: !0,
			help: { "name-server": "Specify address of name server to use" },
			run: (e, t) => {
				let n = this.router;
				n && (n.cfg.nameServers = t ? [] : [.../* @__PURE__ */ new Set([...n.cfg.nameServers, e.ip])]);
			}
		}, e), l({
			modes: ["config"],
			syntax: "ip host <name:word> <ip:ip>",
			no: !0,
			help: { host: "Add an entry to the ip hostname table" },
			run: (e, t) => {
				let n = this.router;
				t ? delete n.cfg.hosts[e.name] : n.cfg.hosts[e.name] = e.ip;
			}
		}, e);
		let x = (e, t) => {
			let n = this.dev.cfg.routing;
			if (e === "rip" && (n.rip ??= ze()), e === "ospf") {
				if (n.ospf && n.ospf.pid !== t) return this.write(`% OSPF process ${n.ospf.pid} is already running. Only one process is supported.\n`);
				n.ospf ??= Be(t);
			}
			if (e === "eigrp") {
				if (n.eigrp && n.eigrp.asn !== t) return this.write(`% EIGRP AS ${n.eigrp.asn} is already running. Only one AS is supported.\n`);
				n.eigrp ??= Ve(t);
			}
			this.mode = "router", this.ctx = {
				ifaces: [],
				proto: e
			}, this.commit();
		}, S = () => e() || !!this.sw?.layer3;
		l({
			modes: ["config"],
			syntax: [
				"router rip",
				"router ospf <id:num:1-65535>",
				"router eigrp <id:num:1-65535>"
			],
			no: !0,
			help: {
				router: "Enable a routing process",
				rip: "Routing Information Protocol (RIP)",
				ospf: "Open Shortest Path First (OSPF)",
				eigrp: "Enhanced Interior Gateway Routing Protocol (EIGRP)"
			},
			run: (e, t) => {
				let n = this.lastLit("rip", "ospf", "eigrp");
				if (t) {
					let t = this.dev;
					if (n === "ospf") {
						if (t.cfg.routing.ospf?.pid !== Number(e.id)) return;
						let n = t instanceof L ? Object.values(t.cfg.interfaces) : [...Object.values(t.cfg.svis), ...Object.values(t.cfg.ports)];
						for (let t of n) t.ospf?.pid === Number(e.id) && delete t.ospf;
					}
					delete t.cfg.routing[n], this.commit();
				} else x(n, e.id ? Number(e.id) : void 0);
			}
		}, S);
		let C = () => this.dev.cfg.routing;
		l({
			modes: ["router"],
			syntax: [
				"network <net:ip>",
				"network <net:ip> <wc:mask>",
				"network <net:ip> <wc:mask> area <area:num:0-4294967295>",
				"network <net:ip> <wc:mask> area <area:ip>"
			],
			no: !0,
			help: {
				network: "Enable routing on an IP network",
				area: "Set the OSPF area ID"
			},
			run: (e, t) => {
				let n = C();
				if (this.ctx.proto === "rip") {
					let r = u(e.net, e.net.startsWith("1") && Number(e.net.split(".")[0]) < 128 ? "255.0.0.0" : Number(e.net.split(".")[0]) < 192 ? "255.255.0.0" : "255.255.255.0");
					n.rip.networks = t ? n.rip.networks.filter((e) => e !== r) : [.../* @__PURE__ */ new Set([...n.rip.networks, r])];
				} else if (this.ctx.proto === "ospf") {
					if (!e.wc || e.area === void 0) throw Error("Incomplete command.");
					let r = {
						network: e.net,
						wildcard: e.wc,
						area: e.area.includes(".") ? i(e.area) : Number(e.area)
					};
					n.ospf.networks = n.ospf.networks.filter((e) => e.network !== r.network || e.wildcard !== r.wildcard), t || n.ospf.networks.push(r);
				} else {
					let r = {
						network: e.net,
						wildcard: e.wc
					};
					n.eigrp.networks = n.eigrp.networks.filter((e) => e.network !== r.network || e.wildcard !== r.wildcard), t || n.eigrp.networks.push(r);
				}
				this.commit();
			}
		}), l({
			modes: ["router"],
			syntax: "version {1|2}",
			no: !0,
			help: { version: "Set routing protocol version" },
			run: (e, t) => {
				if (this.ctx.proto !== "rip") throw Error("Invalid input detected.");
				C().rip.version = t ? 1 : Number(this.lastLit("1", "2")), this.commit();
			}
		}), l({
			modes: ["router"],
			syntax: "auto-summary",
			no: !0,
			help: { "auto-summary": "Enable automatic network number summarization" },
			run: (e, t) => {
				let n = C();
				this.ctx.proto === "rip" && (n.rip.autoSummary = !t), this.ctx.proto === "eigrp" && (n.eigrp.autoSummary = !t), this.commit();
			}
		}), l({
			modes: ["router"],
			syntax: ["passive-interface <if:if>", "passive-interface default"],
			no: !0,
			help: { "passive-interface": "Suppress routing updates on an interface" },
			run: (e, t) => {
				let n = C()[this.ctx.proto], r = e.if ? this.canonicalIf(e.if) : "";
				if (this.ctx.proto === "ospf") {
					let e = C().ospf;
					if (!r) {
						e.passiveDefault = !t, e.activeExceptions = [], e.passive = [], this.commit();
						return;
					}
					if (e.passiveDefault) {
						let n = new Set(e.activeExceptions);
						t ? n.add(r) : n.delete(r), e.activeExceptions = [...n], this.commit();
						return;
					}
				}
				r && (n.passive = t ? n.passive.filter((e) => e !== r) : [.../* @__PURE__ */ new Set([...n.passive, r])], this.commit());
			}
		}), l({
			modes: ["router"],
			syntax: "default-information originate",
			no: !0,
			help: { "default-information": "Control distribution of default information" },
			run: (e, t) => {
				let n = C();
				this.ctx.proto === "rip" && (n.rip.defaultOriginate = !t), this.ctx.proto === "ospf" && (n.ospf.defaultOriginate = !t), this.commit();
			}
		}), l({
			modes: ["router"],
			syntax: [
				"redistribute static",
				"redistribute connected",
				"redistribute static subnets",
				"redistribute static metric <m:num:0-16>"
			],
			no: !0,
			help: { redistribute: "Redistribute information from another routing protocol" },
			run: (e, t) => {
				let n = C(), r = this.lastLit("static", "connected");
				this.ctx.proto === "rip" && (r === "static" ? n.rip.redistributeStatic = !t : n.rip.redistributeConnected = !t), this.ctx.proto === "eigrp" && (n.eigrp.redistributeStatic = !t), this.commit();
			}
		}), l({
			modes: ["router"],
			syntax: ["router-id <id:ip>", "eigrp router-id <id:ip>"],
			no: !0,
			help: { "router-id": "router-id for this OSPF process" },
			run: (e, t) => {
				let n = C();
				this.ctx.proto === "ospf" && (n.ospf.routerId = t ? void 0 : e.id), this.ctx.proto === "eigrp" && (n.eigrp.routerId = t ? void 0 : e.id), this.ctx.proto === "ospf" && this.write("Reload or use \"clear ip ospf process\" command, for this to take effect\n"), this.commit();
			}
		}), l({
			modes: ["router"],
			syntax: "auto-cost reference-bandwidth <bw:num:1-4294967>",
			no: !0,
			run: (e, t) => {
				this.ctx.proto === "ospf" && (C().ospf.refBandwidth = t ? 100 : Number(e.bw)), this.commit();
			}
		}), l({
			modes: ["router"],
			syntax: ["maximum-paths", "maximum-paths <n:num:1-16>"],
			no: !0,
			help: { "maximum-paths": "Maximum equal-cost paths to install" },
			run: (e, t) => {
				if (!t && !e.n) return this.write("% Incomplete command.\n");
				let n = C(), r = this.ctx.proto === "ospf" ? n.ospf : this.ctx.proto === "rip" ? n.rip : void 0;
				if (!r) return this.write("% Maximum paths supported for OSPF and RIP only.\n");
				r.maximumPaths = t ? void 0 : Number(e.n), this.commit();
			}
		}), l({
			modes: ["router"],
			syntax: [
				"log-adjacency-changes",
				"distance <n:num:1-255>",
				"timers basic <x:line>",
				"variance <n:num:1-128>",
				"area <x:line>"
			],
			no: !0,
			hidden: !0,
			run: () => {}
		}), l({
			modes: ["config"],
			syntax: "ip dhcp snooping",
			no: !0,
			help: { snooping: "Enable DHCP snooping on the configured VLANs" },
			run: (e, t) => {
				let n = this.sw;
				n.cfg.dhcpSnooping = {
					enabled: !t,
					vlans: n.cfg.dhcpSnooping?.vlans ?? []
				}, n.snooping.configure(n);
			}
		}, t), l({
			modes: ["config"],
			syntax: "ip dhcp snooping vlan <list:vlans>",
			no: !0,
			help: { vlan: "Enable DHCP snooping on a VLAN or range of VLANs" },
			run: (e, t) => {
				let n = this.sw, r = n.cfg.dhcpSnooping, i = ft(r?.vlans ?? [], e.list, t);
				n.cfg.dhcpSnooping = {
					enabled: !!r?.enabled,
					vlans: i
				}, n.snooping.configure(n);
			}
		}, t), l({
			modes: V,
			syntax: "ip dhcp snooping trust",
			no: !0,
			help: { trust: "Trust DHCP server replies arriving on this switchport" },
			run: (e, t) => {
				let n = this.sw;
				if (this.ctx.ifaces.some((e) => !n.port(e) || n.portCfg(e).routed)) throw Error("Invalid input detected: DHCP snooping requires a Layer 2 switchport");
				for (let e of this.ctx.ifaces) n.portCfg(e).dhcpSnoopingTrust = !t;
				n.snooping.configure(n);
			}
		}, t), l({
			modes: ["config"],
			syntax: "service dhcp",
			no: !0,
			run: (e, t) => {
				(this.router ?? this.sw).cfg.serviceDhcp = !t, this.commit();
			}
		}, S), l({
			modes: ["config"],
			syntax: "ip dhcp pool <name:word>",
			no: !0,
			help: {
				dhcp: "Configure DHCP server and relay parameters",
				pool: "Configure DHCP address pools"
			},
			run: (e, t) => {
				let n = this.router ?? this.sw;
				if (t) return n.cfg.dhcpPools = n.cfg.dhcpPools.filter((t) => t.name !== e.name), this.commit();
				n.cfg.dhcpPools.some((t) => t.name === e.name) || n.cfg.dhcpPools.push({
					name: e.name,
					network: "",
					mask: ""
				}), this.mode = "dhcp", this.ctx = {
					ifaces: [],
					pool: e.name
				}, this.commit();
			}
		}, S), l({
			modes: ["config"],
			syntax: ["ip dhcp excluded-address <a:ip>", "ip dhcp excluded-address <a:ip> <b:ip>"],
			no: !0,
			help: { "excluded-address": "Prevent DHCP from assigning certain addresses" },
			run: (e, t) => {
				let n = this.router ?? this.sw, r = {
					from: e.a,
					to: e.b ?? e.a
				};
				n.cfg.dhcpExcluded = n.cfg.dhcpExcluded.filter((e) => e.from !== r.from || e.to !== r.to), t || n.cfg.dhcpExcluded.push(r), this.commit();
			}
		}, S);
		let w = () => (this.router ?? this.sw).cfg.dhcpPools.find((e) => e.name === this.ctx.pool);
		l({
			modes: ["dhcp"],
			syntax: ["network <net:ip> <mask:mask>", "network <net:ip> /<len:num:0-32>"],
			no: !0,
			help: { network: "Network number and mask" },
			run: (e, t) => {
				let n = w();
				n.network = t ? "" : u(e.net, e.mask), n.mask = t ? "" : e.mask, this.commit();
			}
		}), l({
			modes: ["dhcp"],
			syntax: "default-router <ip:ip>",
			no: !0,
			help: { "default-router": "Default routers" },
			run: (e, t) => void (w().defaultRouter = t ? void 0 : e.ip)
		}), l({
			modes: ["dhcp"],
			syntax: "dns-server <ip:ip>",
			no: !0,
			help: { "dns-server": "DNS servers" },
			run: (e, t) => void (w().dns = t ? void 0 : e.ip)
		}), l({
			modes: ["dhcp"],
			syntax: "option <code:num:150-150> ip <addresses:line>",
			no: !0,
			help: {
				option: "DHCP option",
				ip: "TFTP server IPv4 addresses in selection order"
			},
			run: (e, t) => {
				if (e.code !== "150") throw Error("Invalid DHCP option: specify 150");
				let n = e.addresses?.trim().split(/\s+/);
				if (!t && !n || n && (n.length > 63 || n.some((e) => {
					let t = Number(e.split(".")[0]);
					return !r(e) || t === 0 || t >= 224;
				}))) throw Error("Invalid TFTP server list: expected 1-63 unicast IPv4 addresses");
				w().tftpServers = t ? void 0 : n;
			}
		}), l({
			modes: ["dhcp"],
			syntax: "domain-name <name:word>",
			no: !0,
			help: { "domain-name": "Domain name" },
			run: (e, t) => void (w().domain = t ? void 0 : e.name)
		}), l({
			modes: ["dhcp"],
			syntax: [
				"lease <d:num:0-365>",
				"lease <d:num:0-365> <h:num:0-23>",
				"lease <d:num:0-365> <h:num:0-23> <m:num:0-59>",
				"lease infinite"
			],
			no: !0,
			help: { lease: "Address lease time" },
			run: (e, t) => {
				let n = e.d === void 0 ? 0x7fffffff : Number(e.d) * 86400 + Number(e.h ?? 0) * 3600 + Number(e.m ?? 0) * 60;
				if (!t && !n) throw Error("Invalid DHCP lease duration");
				w().lease = t ? void 0 : n;
			}
		});
		let T = () => this.dev;
		l({
			modes: ["config"],
			syntax: ["access-list <n:num:1-2699> <rest:line>"],
			no: !0,
			help: { "access-list": "Add an access list entry" },
			run: (e, t) => {
				let n = Ye(Number(e.n));
				if (!n) throw Error("Invalid access list number");
				let r = T().cfg.acls;
				if (t && !e.rest) {
					delete r[e.n];
					return;
				}
				let i = r[e.n] ?? {
					type: n,
					entries: []
				}, a = kn(n, R(e.rest ?? ""), (i.entries.at(-1)?.seq ?? 0) + 10);
				if (typeof a == "string") throw Error(a);
				t ? i.entries = i.entries.filter((e) => JSON.stringify({
					...e,
					seq: 0,
					matches: 0
				}) !== JSON.stringify({
					...a,
					seq: 0,
					matches: 0
				})) : i.entries.push(a), r[e.n] = i;
			}
		}), l({
			modes: ["config"],
			syntax: ["ip access-list {standard|extended} <name:word>"],
			no: !0,
			help: {
				"access-list": "Named access-list",
				standard: "Standard Access List",
				extended: "Extended Access List"
			},
			run: (e, t) => {
				let n = this.lastLit("standard", "extended"), r = T().cfg.acls;
				t ? delete r[e.name] : (r[e.name] ??= {
					type: n,
					entries: []
				}, this.mode = n === "standard" ? "acl-std" : "acl-ext", this.ctx = {
					ifaces: [],
					acl: e.name
				});
			}
		}), l({
			modes: ["acl-std", "acl-ext"],
			syntax: [
				"{permit|deny} <rest:line>",
				"<seq:num:1-2147483647> {permit|deny} <rest:line>",
				"remark <text:line>"
			],
			no: !0,
			help: {
				permit: "Specify packets to forward",
				deny: "Specify packets to reject",
				remark: "Access list entry comment"
			},
			run: (e, t) => {
				let n = T().cfg.acls[this.ctx.acl], r = R((this.history[this.history.length - 1] ?? "").replace(/^\s*no\s+/i, ""));
				if (t && r.length === 1 && /^\d+$/.test(r[0])) {
					n.entries = n.entries.filter((e) => e.seq !== Number(r[0]));
					return;
				}
				let i = e.seq ? Number(e.seq) : (n.entries.at(-1)?.seq ?? 0) + 10, a = e.seq ? r.slice(1) : r, o = kn(n.type, a, i);
				if (typeof o == "string") throw Error(o);
				t ? n.entries = n.entries.filter((e) => wn(e) !== wn(o)) : (n.entries.push(o), n.entries.sort((e, t) => e.seq - t.seq));
			}
		}), l({
			modes: ["acl-std", "acl-ext"],
			syntax: "<seq:num:1-2147483647>",
			no: !0,
			hidden: !0,
			run: (e, t) => {
				if (!t) throw Error("Incomplete command.");
				let n = T().cfg.acls[this.ctx.acl];
				n.entries = n.entries.filter((t) => t.seq !== Number(e.seq));
			}
		}), l({
			modes: ["config"],
			syntax: ["ip nat inside source static <local:ip> <global:ip>", "ip nat inside source static {tcp|udp} <local:ip> <lport:num:1-65535> <global:ip> <gport:num:1-65535>"],
			no: !0,
			help: {
				nat: "NAT configuration commands",
				inside: "Inside address translation",
				source: "Source address translation",
				static: "Specify static local->global mapping"
			},
			run: (e, t) => {
				let n = this.router, r = e.lport ? this.lastLit("tcp", "udp") : void 0;
				n.cfg.nat.statics = n.cfg.nat.statics.filter((t) => t.inside !== e.local || t.global !== e.global || t.proto !== r), t || n.cfg.nat.statics.push({
					inside: e.local,
					global: e.global,
					proto: r,
					insidePort: e.lport ? Number(e.lport) : void 0,
					globalPort: e.gport ? Number(e.gport) : void 0
				});
			}
		}, e), l({
			modes: ["config"],
			syntax: [
				"ip nat inside source list <acl:word> interface <if:if>",
				"ip nat inside source list <acl:word> interface <if:if> overload",
				"ip nat inside source list <acl:word> pool <pool:word>",
				"ip nat inside source list <acl:word> pool <pool:word> overload"
			],
			no: !0,
			help: {
				list: "Specify access list describing local addresses",
				pool: "Name pool of global addresses",
				overload: "Overload an address translation"
			},
			run: (e, t) => {
				let n = this.router, r = e.if ? this.canonicalIf(e.if) : void 0, i = /overload\s*$/i.test(this.history.at(-1) ?? "");
				n.cfg.nat.rules = n.cfg.nat.rules.filter((t) => t.acl !== e.acl), t || n.cfg.nat.rules.push({
					acl: e.acl,
					iface: r,
					pool: e.pool,
					overload: i
				});
			}
		}, e), l({
			modes: ["config"],
			syntax: ["ip nat pool <name:word> <start:ip> <end:ip> netmask <mask:mask>", "ip nat pool <name:word> <start:ip> <end:ip> prefix-length <len:num:1-32>"],
			no: !0,
			help: { pool: "Define pool of addresses" },
			run: (e, t) => {
				let n = this.router;
				t ? delete n.cfg.nat.pools[e.name] : n.cfg.nat.pools[e.name] = {
					start: e.start,
					end: e.end,
					mask: e.mask ?? o(Number(e.len))
				};
			}
		}, e), l({
			modes: ["config", "vlan"],
			syntax: "vlan <list:vlans>",
			no: !0,
			help: { vlan: "Vlan commands" },
			run: (e, t) => {
				let r = n(), i = Et(e.list).filter((e) => e >= 1 && e <= 4094);
				if (t) {
					for (let e of i) e !== 1 && !(e >= 1002 && e <= 1005) && delete r.cfg.vlans[e];
					return this.commit();
				}
				for (let e of i) r.cfg.vlans[e] ??= yn(e);
				this.mode = "vlan", this.ctx = {
					ifaces: [],
					vlans: i
				}, this.commit();
			}
		}, a), l({
			modes: ["vlan"],
			syntax: "name <name:word>",
			no: !0,
			help: { name: "Ascii name of the VLAN" },
			run: (e, t) => {
				for (let r of this.ctx.vlans ?? []) n().cfg.vlans[r] = t ? yn(r) : e.name;
			}
		}, a), l({
			modes: ["vlan"],
			syntax: ["state {active|suspend}", "shutdown"],
			no: !0,
			hidden: !0,
			run: () => {}
		}, t), l({
			modes: ["config"],
			syntax: [
				"vtp mode {server|client|transparent|off}",
				"vtp domain <name:word>",
				"vtp password <pw:word>",
				"vtp version <v:num:1-3>"
			],
			no: !0,
			help: { vtp: "Configure global VTP state" },
			run: (e) => {
				let t = this.sw, n = this.lastLit("server", "client", "transparent", "off");
				e.name ? (t.cfg.vtp.domain = e.name, this.write(`Changing VTP domain name from NULL to ${e.name}\n`)) : n && (t.cfg.vtp.mode = n === "off" ? "transparent" : n, this.write(`Setting device to VTP ${n.toUpperCase()} mode.\n`));
			}
		}, t), l({
			modes: ["config"],
			syntax: ["spanning-tree mode {pvst|rapid-pvst|mst}"],
			no: !0,
			help: {
				"spanning-tree": "Spanning Tree Subsystem",
				mode: "Spanning tree operating mode"
			},
			run: (e, t) => {
				let r = this.lastLit("pvst", "rapid-pvst", "mst");
				if (this.router) {
					if (!t && r !== "pvst") return this.write("% Invalid input: router supports PVST only.\n");
					if (this.router.cfg.pvstDefault = !t, !this.router.fabric) return;
				}
				n().cfg.stp.mode = t || r === "mst" ? "pvst" : r, this.commit();
			}
		}, () => t() || e()), l({
			modes: ["config"],
			syntax: [
				"spanning-tree vlan <v:vlans> priority <p:num:0-61440>",
				"spanning-tree vlan <v:vlans> root {primary|secondary}",
				"spanning-tree vlan <v:vlans>"
			],
			no: !0,
			help: {
				priority: "Set the bridge priority for the spanning tree",
				root: "Configure switch as root"
			},
			run: (e, t) => {
				let n = this.sw;
				if (e.p) {
					if (Number(e.p) % 4096) return this.write("% Bridge Priority must be in increments of 4096.\n% Allowed values are:\n  0     4096  8192  12288 16384 20480 24576 28672\n  32768 36864 40960 45056 49152 53248 57344 61440\n");
					n.cfg.stp.priority = t ? 32768 : Number(e.p);
				} else this.lastLit("primary", "secondary") ? n.cfg.stp.priority = t ? 32768 : this.lastLit("primary", "secondary") === "primary" ? 24576 : 28672 : n.cfg.stp.enabled = !t;
				this.commit();
			}
		}, t), l({
			modes: ["config"],
			syntax: [
				"spanning-tree portfast default",
				"spanning-tree portfast bpduguard default",
				"spanning-tree extend system-id"
			],
			no: !0,
			hidden: !0,
			run: () => {}
		}, t), l({
			modes: ["config"],
			syntax: "mac address-table aging-time <s:num:0-1000000>",
			no: !0,
			run: (e, t) => void (this.sw.cfg.macAging = t ? 300 : Number(e.s))
		}, t), l({
			modes: ["config"],
			syntax: "mac address-table static <mac:mac> vlan <v:num:1-4094> interface <if:if>",
			no: !0,
			run: (e, t) => {
				let n = this.sw, r = `${e.v}|${v(e.mac)}`, i = n.port(this.canonicalIf(e.if));
				if (!i) return this.write("% Invalid interface\n");
				t ? n.macTable.delete(r) : n.macTable.set(r, {
					port: i,
					time: 0,
					type: "static"
				});
			}
		}, t), l({
			modes: ["config", "line"],
			syntax: [
				"line console <a:num:0-0>",
				"line vty <a:num:0-15> <b:num:0-15>",
				"line vty <a:num:0-15>",
				"line aux <a:num:0-0>"
			],
			help: {
				line: "Configure a terminal line",
				console: "Primary terminal line",
				vty: "Virtual terminal"
			},
			run: () => {
				let e = this.lastLit("console", "vty", "aux");
				this.mode = "line", this.ctx = {
					ifaces: [],
					line: e === "vty" ? "vty" : "con"
				};
			}
		}), l({
			modes: ["line"],
			syntax: ["password <pw:word>", "password <enc:num:7-7> <pw:word>"],
			no: !0,
			help: { password: "Set a password" },
			run: (e, t) => {
				let n = this.dev.ios, r = t ? void 0 : this.pwArg(e);
				this.ctx.line === "vty" ? n.vtyPassword = r : n.consolePassword = r;
			}
		}), l({
			modes: ["line"],
			syntax: ["login", "login local"],
			no: !0,
			help: {
				login: "Enable password checking",
				local: "Local password checking"
			},
			run: (e, t) => {
				let n = this.dev.ios, r = /local\s*$/i.test(this.history.at(-1) ?? "");
				this.ctx.line === "vty" ? n.vtyLogin = t ? "none" : r ? "local" : "password" : n.consoleLogin = !t, t || r || this.ctx.line !== "vty" || n.vtyPassword || this.write("% Login disabled on line 1, until 'password' is set\n");
			}
		}), l({
			modes: ["line"],
			syntax: [
				"transport input {telnet|ssh|all|none}",
				"transport input telnet ssh",
				"transport input ssh telnet"
			],
			no: !0,
			help: {
				transport: "Define transport protocols for line",
				input: "Define which protocols to use when connecting to the terminal server"
			},
			run: (e, t) => {
				let n = (this.history.at(-1) ?? "").toLowerCase();
				this.dev.ios.vtyTransport = t || /telnet/.test(n) && /ssh/.test(n) ? "all" : this.lastLit("telnet", "ssh", "all", "none");
			}
		}), l({
			modes: ["line"],
			syntax: ["exec-timeout <m:num:0-35791>", "exec-timeout <m:num:0-35791> <s:num:0-2147483>"],
			no: !0,
			help: { "exec-timeout": "Set the EXEC timeout" },
			run: (e, t) => void (this.dev.ios.execTimeout = t ? 10 : Number(e.m))
		}), l({
			modes: ["line"],
			syntax: "logging synchronous",
			no: !0,
			help: { logging: "Modify message logging facilities" },
			run: (e, t) => void (this.dev.ios.logging.synchronous = !t)
		}), l({
			modes: ["line"],
			syntax: ["privilege level <n:num:0-15>", "history size <n:num:0-256>"],
			no: !0,
			hidden: !0,
			run: () => {}
		});
	}
	sviOrSubUp(e) {
		return this.stack().ifByName(e)?.isUp() ?? !1;
	}
	get lastLine() {
		return (this.history.at(-1) ?? "").toLowerCase();
	}
	lastLit(...e) {
		let t = R((this.history.at(-1) ?? "").toLowerCase());
		for (let n = t.length - 1; n >= 0; n--) {
			let r = e.find((r) => r.startsWith(t[n]) && t[n].length > 0 && (r === t[n] || e.filter((e) => e.startsWith(t[n])).length === 1));
			if (r) return r;
		}
	}
	ping(e) {
		this.busy = !0;
		let t = Number(e.n ?? 5), n = Number(e.size ?? 100), i = Number(e.t ?? 2) * 1e3;
		this.resolveHost(e.host, (a) => {
			if (!a) return this.write("% Unrecognized host or address, or protocol not running.\n\n"), this.finish();
			let o = this.stack(), s;
			if (e.src) {
				if (r(e.src)) s = e.src;
				else {
					let t = Ct(e.src);
					if (s = t ? o.ifByName(this.canonicalIf(t))?.ip : void 0, !s) return this.write("% Invalid source interface - IP not enabled or interface is down\n"), this.finish();
				}
			}
			this.write(`Type escape sequence to abort.\nSending ${t}, ${n}-byte ICMP Echos to ${a}, timeout is ${i / 1e3} seconds:\n${s ? `Packet sent with a source address of ${s}\n` : ""}`);
			let c = 0, l = 0, u = [], d = !1;
			this.abortFn = () => d = !0;
			let f = o.newEchoIdent(), p = () => {
				if (!d) {
					if (c >= t) {
						let e = Math.floor(l * 100 / t);
						return this.write(`\nSuccess rate is ${e} percent (${l}/${t})${l ? `, round-trip min/avg/max = ${Math.floor(Math.min(...u))}/${Math.floor(u.reduce((e, t) => e + t, 0) / u.length)}/${Math.ceil(Math.max(...u))} ms` : ""}\n`), this.finish();
					}
					c++, o.sendEcho(a, {
						timeout: i,
						seq: c,
						ident: f,
						src: s,
						size: Math.max(0, n - 28)
					}, (e) => {
						d || (e.kind === "reply" ? (l++, u.push(e.rtt ?? 0), this.write("!")) : e.kind === "unreachable" ? this.write("U") : e.kind === "ttl-exceeded" ? this.write("&") : this.write("."), p());
					});
				}
			};
			p();
		});
	}
	traceroute(e) {
		this.busy = !0, this.resolveHost(e, (e) => {
			if (!e) return this.write("% Unrecognized host or address, or protocol not running.\n\n"), this.finish();
			let t = this.stack();
			this.write(`Type escape sequence to abort.\nTracing the route to ${e}\n\n`);
			let n = 1, r = !1;
			this.abortFn = () => r = !0;
			let i = t.newEchoIdent(), a = () => {
				if (r) return;
				let o = 0, s = `  ${String(n).padStart(2)}  `, c, l = !1, u = () => {
					r || t.sendEcho(e, {
						ttl: n,
						timeout: 3e3,
						seq: n * 10 + o,
						ident: i
					}, (e) => {
						if (!r) {
							if (e.kind === "timeout" ? s += "*    " : (c || (c = e.from, s += `${(e.from ?? "").padEnd(16)}`), s += `${Math.round(e.rtt ?? 0)} msec  `, (e.kind === "reply" || e.kind === "unreachable") && (l = !0)), o++, o < 3) return u();
							if (this.write(s.trimEnd() + "\n"), n++, l || n > 30) return this.finish();
							a();
						}
					});
				};
				u();
			};
			a();
		});
	}
};
function wn(e) {
	return JSON.stringify({
		...e,
		seq: 0,
		matches: 0
	});
}
function Tn(e, t) {
	let n = e.split("\n"), r = n.findIndex((e) => e === `interface ${t}`);
	if (r < 0) return "% Invalid interface";
	let i = [n[r]];
	for (let e = r + 1; e < n.length && n[e] !== "!"; e++) i.push(n[e]);
	return `Building configuration...\n\nCurrent configuration : ${i.join("\n").length} bytes\n!\n${i.join("\n")}\nend`;
}
function En(e) {
	let t = e.serializeRunning(), n = e.hostname, r = e.ios;
	e.loadRunning(structuredClone(e.startup));
	let i = vn(e).replace(/^Building configuration\.\.\.\n\nCurrent configuration : (\d+) bytes/, "Using $1 bytes");
	return e.loadRunning(t), e.hostname = n, e.ios = r, i;
}
function Dn(e, t) {
	return e[t] === "any" ? {
		addr: "0.0.0.0",
		wc: "255.255.255.255",
		next: t + 1
	} : e[t] === "host" && r(e[t + 1]) ? {
		addr: e[t + 1],
		wc: "0.0.0.0",
		next: t + 2
	} : r(e[t]) ? r(e[t + 1]) ? {
		addr: e[t],
		wc: e[t + 1],
		next: t + 2
	} : {
		addr: e[t],
		wc: "0.0.0.0",
		next: t + 1
	} : null;
}
function On(e, t) {
	let n = e[t];
	if (!n || ![
		"eq",
		"neq",
		"gt",
		"lt",
		"range"
	].includes(n)) return { next: t };
	let r = (e) => /^\d+$/.test(e) ? Number(e) : Xe[e], i = r(e[t + 1]);
	return i === void 0 ? { next: t } : n === "range" ? {
		m: {
			op: n,
			a: i,
			b: r(e[t + 2])
		},
		next: t + 3
	} : {
		m: {
			op: n,
			a: i
		},
		next: t + 2
	};
}
function kn(e, t, n) {
	let r = t.map((e) => e.toLowerCase());
	if (r[0] === "remark") return {
		seq: n,
		action: "remark",
		protocol: "ip",
		src: {
			addr: "0.0.0.0",
			wc: "255.255.255.255"
		},
		remark: t.slice(1).join(" ")
	};
	let i = r[0];
	if (i !== "permit" && i !== "deny") return "Invalid input detected: expected permit, deny or remark";
	if (e === "standard") {
		let e = Dn(r, 1);
		return e ? {
			seq: n,
			action: i,
			protocol: "ip",
			src: {
				addr: An(e.addr, e.wc),
				wc: e.wc
			},
			log: r[e.next] === "log"
		} : "Invalid input detected";
	}
	let a = r[1];
	if (![
		"ip",
		"icmp",
		"tcp",
		"udp",
		"ospf",
		"eigrp"
	].includes(a)) return "Invalid input detected: unknown protocol";
	let o = Dn(r, 2);
	if (!o) return "Invalid input detected at source address";
	let s = o.next, c = On(r, s);
	s = c.next;
	let l = Dn(r, s);
	if (!l) return "Invalid input detected at destination address";
	s = l.next;
	let u = On(r, s);
	s = u.next;
	let d = {
		seq: n,
		action: i,
		protocol: a,
		src: {
			addr: An(o.addr, o.wc),
			wc: o.wc
		},
		dst: {
			addr: An(l.addr, l.wc),
			wc: l.wc
		},
		srcPort: c.m,
		dstPort: u.m
	};
	for (; s < r.length; s++) if (r[s] === "established") d.established = !0;
	else if (r[s] === "log") d.log = !0;
	else if (a === "icmp" && Ze.includes(r[s])) d.icmpType = r[s];
	else return `Invalid input detected at '${t[s]}'`;
	return d;
}
function An(e, t) {
	return u(e, l(t));
}
var jn = {
	show: "Show running system information",
	"running-config": "Current operating configuration",
	"startup-config": "Contents of startup configuration",
	version: "System hardware and software status",
	ip: "IP information",
	interface: "IP interface status and configuration",
	interfaces: "Interface status and configuration",
	brief: "Brief summary of IP status and configuration",
	route: "IP routing table",
	arp: "ARP table",
	cdp: "CDP information",
	lldp: "LLDP information",
	neighbors: "neighbor entries",
	clock: "Display the system clock",
	history: "Display the session command history",
	"access-lists": "List access lists",
	protocols: "IP routing protocol process parameters and statistics",
	ospf: "OSPF information",
	eigrp: "IP-EIGRP show commands",
	dhcp: "Show items in the DHCP database",
	binding: "DHCP address bindings",
	nat: "IP NAT information",
	translations: "Translation entries",
	mac: "MAC configuration",
	"address-table": "MAC forwarding table",
	vlan: "VTP VLAN status",
	trunk: "Show interface trunk information",
	status: "Show interface line status",
	etherchannel: "EtherChannel information",
	"spanning-tree": "Spanning tree topology",
	"port-security": "Show secure port information",
	ssh: "Information on SSH",
	flash: "display information about flash: file system",
	logging: "Show the contents of logging buffers",
	users: "Display information about terminal lines"
};
function Mn(e) {
	let t = /* @__PURE__ */ new Map(), n = (n) => (r, i, a) => {
		let o;
		try {
			o = JSON.parse(r);
		} catch {
			return a(null);
		}
		let s = e.ios, c = (e, t, n = !1, r, i = !1) => a(JSON.stringify({
			out: e,
			prompt: r ?? t?.prompt() ?? "",
			hidden: i || !!t?.hidden,
			closed: n
		}));
		if (o.op === "open") {
			if (s.vtyTransport !== "all" && s.vtyTransport !== n || n === "ssh" && !s.sshKeyBits) return a(null);
			if (n === "telnet" && s.vtyLogin === "none" && !s.vtyPassword || n === "telnet" && s.vtyLogin === "password" && !s.vtyPassword) return c("\nPassword required, but none set\n", void 0, !0);
			let r = new Cn(e);
			r.vty = !0;
			let i = "";
			r.attach((e) => i += e), r.open();
			let l = {
				s: r,
				stage: "ready",
				user: o.user,
				tries: 0
			};
			t.set(o.sid, l);
			let u = i;
			return n === "ssh" || s.vtyLogin === "local" ? n === "telnet" ? (l.stage = "user", c(`${u}\nUser Access Verification\n\n`, r, !1, "Username: ")) : (l.stage = "password", c(`${u}`, r, !1, "Password: ", !0)) : s.vtyLogin === "password" ? (l.stage = "password", c(`${u}\nUser Access Verification\n\n`, r, !1, "Password: ", !0)) : c(u, r);
		}
		let l = t.get(o.sid);
		if (!l) return c("", void 0, !0);
		if (o.op === "close") return t.delete(o.sid), c("", void 0, !0);
		let u = o.line ?? "", d = l.s;
		if (l.stage === "user") return l.user = u.trim(), l.stage = "password", c("", d, !1, "Password: ", !0);
		if (l.stage === "password") return (n === "ssh" || s.vtyLogin === "local" ? s.users.some((e) => e.name === l.user && e.secret === u) : u === s.vtyPassword) ? (l.stage = "ready", c("\n", d)) : ++l.tries >= 3 ? (t.delete(o.sid), c("% Bad passwords\n", void 0, !0)) : c("% Login invalid\n\n", d, !1, l.user && s.vtyLogin === "local" && n === "telnet" ? "Username: " : "Password: ", l.user === void 0 || s.vtyLogin !== "local");
		let f = "";
		d.detach(), d.attach((e) => f += e), d.input(u);
		let p = () => {
			let e = f, n = e.indexOf("\n");
			e = n >= 0 ? e.slice(n + 1) : "";
			let r = d.prompt();
			e.endsWith(r) && (e = e.slice(0, e.length - r.length)), d.closed && t.delete(o.sid), c(e, d, d.closed);
		};
		if (!d.busy) return p();
		let m = () => d.busy ? e.schedule(50, m) : p();
		e.schedule(50, m);
	};
	e.stack.tcp.set(23, n("telnet")), e.stack.tcp.set(22, n("ssh"));
}
// src/engine/devices/boundary.ts
function Nn(e) {
	if (!e || typeof e.ip != "string" || typeof e.mask != "string" || typeof e.start != "string" || typeof e.gateway != "string" || typeof e.dns != "string" || !r(e.ip) || !c(e.mask) || e.mask === "0.0.0.0" || !r(e.start) || !Number.isSafeInteger(e.max) || e.max <= 0 || e.lease !== void 0 && (!Number.isFinite(e.lease) || e.lease <= 0)) return !1;
	let t = u(e.ip, e.mask), n = d(e.ip, e.mask);
	return e.ip !== t && e.ip !== n && p(e.start, e.ip, e.mask) && e.start !== t && i(e.start) + e.max - 1 < i(n) && (!e.dns || r(e.dns)) && (!e.gateway || r(e.gateway));
}
var H = class extends ce {
	kind;
	model;
	autoMdix = !0;
	radioMode = "boundary";
	radioPorts = [];
	lan;
	lanIf;
	lanStack;
	dhcpServer;
	get stack() {
		return this.lanStack ??= new de(this, !1, () => this.lanIf ? [this.lanIf] : []);
	}
	constructor(e, t, n, r) {
		super(e, t), this.kind = n, this.model = r;
	}
	setPorts(e) {
		this.ports = [...new Set(e)].filter((e) => typeof e == "string" && /^[\w/ .-]{1,50}$/.test(e)).slice(0, 64).map((e) => new N(this, e, e, "copper", 100));
	}
	isWirelessPort(e) {
		return this.radioPorts.includes(e);
	}
	addStation(e) {
		let t = e ? "local" : "bridged";
		if (this.kind !== "ap" || this.radioPorts.length >= 512 || this.radioMode !== "boundary" && this.radioMode !== t || e && !Nn(e) || !e && this.ports.length - this.radioPorts.length !== 1) return;
		let n = "RadioStation" + (this.radioPorts.length + 1);
		if (this.port(n)) return;
		let r = new N(this, n, n, "wireless", 100);
		if (this.ports.push(r), this.radioPorts.push(r), this.radioMode = t, e && !this.lanIf) {
			this.lan = e, this.lanIf = {
				name: "WirelessLAN",
				ip: e.ip,
				mask: e.mask,
				mac: r.mac,
				isUp: () => this.radioPorts.some((e) => e.isUp),
				output: (e) => this.forwardRadio(e)
			};
			let t = this.dhcpServer = new pe(this.stack);
			t.pools = [{
				name: "WirelessLAN",
				network: u(e.ip, e.mask),
				mask: e.mask,
				start: e.start,
				max: e.max,
				lease: e.lease,
				defaultRouter: e.gateway && e.gateway !== "0.0.0.0" ? e.gateway : void 0,
				dns: e.dns && e.dns !== "0.0.0.0" ? e.dns : void 0
			}], this.stack.udp.set(67, (e, n, r) => {
				n.data.kind === "dhcp" && !n.data.relayIp && t.handle(r, e, n.data);
			});
		}
		return r;
	}
	forwardRadio(e, t) {
		let n = !1;
		for (let r of this.radioPorts) !r.isUp || r === t || e.dst !== "ff:ff:ff:ff:ff:ff" && r.peer?.mac !== e.dst || (this.send(r, e), n = !0);
		return n;
	}
	receive(e, t) {
		if (this.radioMode === "boundary" || this.radioMode === "local" && !this.isWirelessPort(e)) {
			this.drop(t, "Imported boundary: forwarding is not simulated");
			return;
		}
		if (t.vlan !== void 0 || !["arp", "ipv4"].includes(t.payload.kind) || this.isWirelessPort(e) && e.peer?.mac !== t.src) return;
		let n = this.forwardRadio(t, e);
		if (this.lanIf) (t.dst === this.lanIf.mac || t.dst === "ff:ff:ff:ff:ff:ff") && this.stack.receive(this.lanIf, t);
		else if (this.isWirelessPort(e) && (!n || t.dst === "ff:ff:ff:ff:ff:ff")) {
			let e = this.ports[0];
			e.isUp && this.send(e, t);
		}
	}
	stop() {
		this.lanStack?.reset(), this.dhcpServer?.reset();
	}
	serialize() {
		return {
			hostname: this.hostname,
			wired: this.ports.filter((e) => !this.isWirelessPort(e)).map((e) => e.name),
			...this.radioPorts.length ? {
				radioMode: this.radioMode,
				stations: this.radioPorts.length,
				lan: this.lan
			} : {}
		};
	}
	load(e) {
		if (this.radioMode = "boundary", this.radioPorts = [], this.lan = this.lanIf = this.lanStack = this.dhcpServer = void 0, this.setPorts(Array.isArray(e.wired) ? e.wired : []), typeof e.stations == "number" && Number.isInteger(e.stations) && e.stations <= 512) {
			if (e.radioMode === "local") {
				if (!Nn(e.lan)) return;
			} else if (e.radioMode !== "bridged" || e.lan !== void 0 || /^wirelessrouter$/i.test(this.model.replace(/[\s_-]/g, ""))) return;
			for (let t = 0; t < e.stations; t++) this.addStation(e.lan);
		}
	}
}, Pn = "openpacketlab";
function Fn(e, t, n, r) {
	let i = (e) => (Mn(e), e);
	switch (e) {
		case "ap":
		case "firewall": return new H(t, n, e, r ?? e);
		case "router": return i(new L(t, n, r ?? "router"));
		case "switch": return i(new I(t, n, !1));
		case "l3switch": return i(new I(t, n, !0));
		case "hub": return new gt(t, n);
		default: return new F(t, e, n);
	}
}
function In(e) {
	return e instanceof L ? e.variant : e instanceof H ? e.model : void 0;
}
function Ln(e, t) {
	let n = (/* @__PURE__ */ new Date()).toISOString();
	return {
		format: Pn,
		version: 1,
		name: t.name,
		description: t.description,
		created: t.created ?? n,
		modified: n,
		devices: [...e.devices.values()].map((e) => ({
			id: e.id,
			kind: e.kind,
			variant: In(e),
			x: Math.round(e.x),
			y: Math.round(e.y),
			powered: e.powered,
			config: e.serialize()
		})),
		links: [...e.links.values()].map((e) => ({
			id: e.id,
			a: {
				device: e.a.device.id,
				port: e.a.name
			},
			b: {
				device: e.b.device.id,
				port: e.b.name
			},
			cable: e.cable,
			...e.fault ? { fault: e.fault } : {}
		})),
		notes: t.notes ?? [],
		view: t.view,
		...t.guide ? { guide: t.guide } : {}
	};
}
function Rn(e) {
	let t = e;
	if (!t || typeof t != "object" || t.format !== "openpacketlab") throw Error("This file is not an OpenPacketLab project.");
	if (typeof t.version != "number" || t.version > 1) throw Error("This project was saved by a newer version of OpenPacketLab. Please update the app.");
	if (!Array.isArray(t.devices) || !Array.isArray(t.links)) throw Error("The project file is damaged.");
	return t.notes ??= [], t;
}
function zn(e, t = {}) {
	let n = Rn(e), r = new le();
	r.time = t.time ?? 0;
	for (let e of n.devices) {
		let n = Fn(e.kind, e.id, String(e.config.hostname ?? e.id), e.variant);
		n.x = e.x, n.y = e.y, n.load(e.config), n.powered = e.powered !== !1, t.prepare?.(n), r.add(n);
	}
	for (let e of n.links) {
		let t = r.devices.get(e.a.device)?.port(e.a.port), n = r.devices.get(e.b.device)?.port(e.b.port);
		if (t && n && !t.link && !n.link) {
			let i = r.connect(t, n, e.cable, e.id);
			e.fault && e.fault in re && (i.fault = e.fault);
		}
	}
	return {
		net: r,
		project: n
	};
}
// src/interop/xml.ts
var Bn = {
	lt: "<",
	gt: ">",
	amp: "&",
	quot: "\"",
	apos: "'"
};
function Vn(e) {
	return e.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (e, t) => {
		if (t[0] === "#") {
			let n = t[1] === "x" || t[1] === "X" ? parseInt(t.slice(2), 16) : parseInt(t.slice(1), 10);
			return Number.isFinite(n) ? String.fromCodePoint(n) : e;
		}
		return Bn[t] ?? e;
	});
}
function U(e) {
	let t = {
		name: "#root",
		attrs: {},
		children: [],
		text: ""
	}, n = [t], r = 0, i = e.length;
	for (; r < i;) {
		let t = e.indexOf("<", r);
		if (t < 0) break;
		if (t > r && (n[n.length - 1].text += Vn(e.slice(r, t))), e.startsWith("<!--", t)) {
			let n = e.indexOf("-->", t + 4);
			r = n < 0 ? i : n + 3;
			continue;
		}
		if (e.startsWith("<![CDATA[", t)) {
			let a = e.indexOf("]]>", t + 9);
			n[n.length - 1].text += e.slice(t + 9, a < 0 ? i : a), r = a < 0 ? i : a + 3;
			continue;
		}
		if (e[t + 1] === "?" || e[t + 1] === "!") {
			let n = e.indexOf(">", t);
			r = n < 0 ? i : n + 1;
			continue;
		}
		let a = Hn(e, t), o = e.slice(t + 1, a);
		if (r = a + 1, o[0] === "/") {
			let e = o.slice(1).trim();
			for (let t = n.length - 1; t > 0; t--) if (n[t].name === e) {
				n.length = t;
				break;
			}
			continue;
		}
		let s = o.endsWith("/"), c = s ? o.slice(0, -1) : o, l = /^([^\s/>]+)/.exec(c);
		if (!l) continue;
		let u = {
			name: l[1],
			attrs: {},
			children: [],
			text: ""
		};
		for (let e of c.slice(l[1].length).matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) u.attrs[e[1]] = Vn(e[3] ?? e[4] ?? "");
		n[n.length - 1].children.push(u), s || n.push(u);
	}
	return t;
}
function Hn(e, t) {
	let n = null;
	for (let r = t + 1; r < e.length; r++) {
		let t = e[r];
		if (n) t === n && (n = null);
		else if (t === "\"" || t === "'") n = t;
		else if (t === ">") return r;
	}
	return e.length - 1;
}
var W = (e, t) => e?.children.find((e) => e.name === t), G = (e, t) => e?.children.filter((e) => e.name === t) ?? [];
function K(e, t) {
	let n = e;
	for (let e of t.split("/")) n = W(n, e);
	return n?.text.trim() ?? "";
}
function q(e, t, n = []) {
	for (let r of e.children) r.name === t && n.push(r), q(r, t, n);
	return n;
}
// src/interop/wireless.ts
var Un = (e) => q(e, "PORT").filter((e) => K(e, "TYPE")), Wn = (e) => /^(?:true|1)$/i.test(K(e, "POWER")), Gn = (e) => /^(?:false|0)$/i.test(K(e, "POWER")), Kn = (e) => /^eHostWireless/i.test(K(e, "TYPE")), qn = (e) => W(W(e, "WIRELESS_CLIENT"), "WIRELESS_COMMON"), Jn = (e) => W(W(W(e, "WIRELESS_CLIENT"), "CURRENT_PROFILE"), "WIRELESS_PROFILE"), Yn = (e) => W(W(e, "WEP_PROCESS"), "KEY")?.text ?? "", Xn = (e) => W(e, "SSID")?.text ?? "", Zn = (e) => /^(?:1|true)$/i.test(e);
function Qn(e) {
	if (!_(e)) return "";
	let t = v(e);
	return t !== "00:00:00:00:00:00" && !(parseInt(t.slice(0, 2), 16) & 1) ? t : "";
}
function $n(e) {
	let t = /* @__PURE__ */ new Map();
	for (let { engine: n, index: a } of e) for (let e of q(n, "DHCP_SERVER").flatMap((e) => q(e, "POOL"))) {
		let n = K(e, "START_IP"), o = K(e, "MASK"), s = Number(K(e, "MAX_USERS")), l = K(e, "DEFAULT_ROUTER");
		if (!(!r(n) || !c(o) || !Number.isSafeInteger(s) || s <= 0)) for (let c of q(e, "DHCP_POOL_LEASE")) {
			let e = Qn(K(c, "MAC_ADDRESS")), f = K(c, "IP_ADDRESS");
			!e || !r(f) || !p(f, n, o) || i(f) < i(n) || i(f) - i(n) >= s || f === l || f === u(n, o) || f === d(n, o) || /^(?:0\.|127\.|169\.254\.)/.test(f) || t.set(e, t.has(e) ? null : {
				server: "pt" + a,
				ip: f,
				gateway: l
			});
		}
	}
	return t;
}
function er(e) {
	let t = W(e, "DHCP_SERVER");
	if (!t || !Zn(K(t, "ENABLED")) || W(t, "DHCP_RESERVATIONS")?.children.length) return;
	let n = q(t, "POOL");
	if (n.length !== 1) return;
	let a = n[0], o = K(a, "LEASE_TIME"), s = {
		ip: K(e, "LAN_IP_ADDRESS"),
		mask: K(e, "LAN_SUBNET_MASK"),
		start: K(a, "START_IP"),
		max: Number(K(a, "MAX_USERS")),
		gateway: K(a, "DEFAULT_ROUTER"),
		dns: K(a, "DNS_SERVER"),
		lease: o ? Number(o) / 1e3 : void 0
	}, c = K(a, "END_IP");
	if (K(a, "MASK") === s.mask && Nn(s) && (!c || r(c) && i(c) === i(s.start) + s.max - 1)) return s;
}
function tr(e, t) {
	return ["AUTHEN_TYPE", "ENCRYPT_TYPE"].every((n) => K(e, n) === K(t, n)) && (K(e, "AUTHEN_TYPE") === "0" || Yn(e) === Yn(t));
}
function nr(e) {
	let t = K(e, "AUTHEN_TYPE"), n = K(e, "ENCRYPT_TYPE");
	return [
		"SSID",
		"ENCRYPT_TYPE",
		"AUTHEN_TYPE"
	].some((t) => G(e, t).length !== 1) ? !1 : t === "0" && n === "0" || t === "4" && n === "4" && !!Yn(e).trim() && G(e, "WEP_PROCESS").length === 1 && G(W(e, "WEP_PROCESS"), "KEY").length === 1 && !K(e, "WEP_PROCESS/USERID");
}
function rr(e, t, n) {
	let r = t.flatMap(({ engine: t, index: n, type: r }) => {
		let i = e.devices.get("pt" + n), a = W(t, "WIRELESS_SERVER"), o = W(a, "WIRELESS_COMMON");
		if (!(i instanceof H) || i.kind !== "ap" || !o || !a) return [];
		let s = Un(t);
		return [{
			engine: t,
			ap: i,
			config: o,
			server: a,
			rf: s.filter((e) => /^eAccessPointWireless/i.test(K(e, "TYPE"))),
			hardware: s,
			local: /^wirelessrouter$/i.test(r.replace(/[\s_-]/g, ""))
		}];
	}), i = t.flatMap(({ engine: t, index: r }) => {
		let i = e.devices.get("pt" + r);
		if (!(i instanceof F) || n.has(i.id)) return [];
		let a = Un(t), o = a.filter((e) => Kn(e) && Zn(K(e, "PORT_DHCP_ENABLE")));
		if (!o.length) return [];
		let s = o[0];
		return [{
			engine: t,
			host: i,
			nic: s,
			nics: a,
			mac: Qn(K(s, "MACADDRESS"))
		}];
	});
	if (!i.length) return [];
	let a = $n(t), o = /* @__PURE__ */ new Map();
	for (let e of t) for (let t of Un(e.engine)) {
		let e = Qn(K(t, "MACADDRESS"));
		e && o.set(e, (o.get(e) ?? 0) + 1);
	}
	return i.map(({ engine: t, host: n, nic: i, nics: s, mac: c }) => {
		let l = Jn(t), u = qn(t), d = a.get(c), f = K(l, "IP_ADDRESS") || K(i, "IP"), p = K(t, "GATEWAY") || K(i, "PORT_GATEWAY"), m = !!d && o.get(c) === 1 && (!f || f === d.ip) && (!p || p === d.gateway), h = {
			device: n.id,
			savedLease: m,
			...m ? { server: d.server } : {}
		};
		if (s.filter(Kn).length !== 1 || s.some((e) => e !== i && Wn(e) && !/bluetooth/i.test(K(e, "TYPE")))) return {
			...h,
			state: "ambiguous",
			reason: "hardware"
		};
		if (n.nic.media = "wireless", n.ipConfig = {
			mode: "dhcp",
			ip: "",
			mask: "",
			dns: "",
			gateway: ""
		}, n.applyConfig(), !n.powered || Gn(t) || Gn(i)) return {
			...h,
			state: "powered-off",
			reason: "power"
		};
		if (!Wn(t) || !Wn(i) || !c || o.get(c) !== 1) return {
			...h,
			state: "unsupported",
			reason: "hardware"
		};
		n.nic.mac = c, C(c);
		let g = K(t, "DHCP_CLIENT/PORT_DATA_MAP/PORT_DATA_ENTRY/PORT");
		if (!u || !Xn(u).trim() || G(W(t, "WIRELESS_CLIENT"), "WIRELESS_COMMON").length !== 1 || g && !/^Wireless0$/i.test(g) || l && (!Zn(K(l, "DHCP_ENABLED")) || Xn(l) !== Xn(u) || ["AUTHEN_TYPE", "ENCRYPT_TYPE"].some((e) => K(l, e) !== K(u, e)) || K(u, "AUTHEN_TYPE") !== "0" && W(l, "WEP_KEY")?.text !== Yn(u) || !["", "1"].includes(K(l, "VLAN")))) return {
			...h,
			state: "unsupported",
			reason: "policy"
		};
		let _ = r.filter((e) => Xn(e.config) === Xn(u));
		if (!_.length) return {
			...h,
			state: "no-match",
			reason: "ssid"
		};
		if (_.length !== 1) return {
			...h,
			state: "ambiguous",
			reason: "ambiguous"
		};
		let { engine: v, ap: y, config: b, rf: x, hardware: S, server: w, local: T } = _[0], E = {
			...h,
			ap: y.id
		};
		if (x.length !== 1 || G(w, "WIRELESS_COMMON").length !== 1) return {
			...E,
			state: "unsupported",
			reason: "hardware"
		};
		if (!y.powered || Gn(v) || Gn(x[0])) return {
			...E,
			state: "powered-off",
			reason: "radio"
		};
		if (!Wn(v) || !Wn(x[0])) return {
			...E,
			state: "unsupported",
			reason: "radio"
		};
		if (!nr(u) || !nr(b) || !/^(?:0|false)$/i.test(K(w, "MAC_FILTER_ENABLED"))) return {
			...E,
			state: "unsupported",
			reason: "policy"
		};
		if (!tr(u, b)) return {
			...E,
			state: "incompatible",
			reason: "security"
		};
		if (K(u, "RADIO_BAND") !== "0" || K(b, "RADIO_BAND") !== "0" || !["", "7"].includes(K(u, "NETWORK_MODE")) || ![
			"",
			"3",
			"7"
		].includes(K(b, "NETWORK_MODE")) || !/^eHostWirelessN$/i.test(K(i, "TYPE")) || !/^eAccessPointWireless[GN]$/i.test(K(x[0], "TYPE"))) return {
			...E,
			state: "unsupported",
			reason: "radio"
		};
		let D;
		if (T) {
			if (D = er(v), !D) return {
				...E,
				state: "unsupported",
				reason: "pool"
			};
		} else {
			let e = S.filter((e) => /Copper.*Ethernet/i.test(K(e, "TYPE")));
			if (e.length !== 1 || !Wn(e[0]) || y.ports[0]?.media !== "copper" || !y.ports[0].isUp) return {
				...E,
				state: "unsupported",
				reason: "uplink"
			};
		}
		let O = y.addStation(D);
		return O ? (e.connect(n.nic, O, "wireless"), {
			...E,
			state: T ? "local" : "bridged"
		}) : {
			...E,
			state: "unsupported",
			reason: "hardware"
		};
	});
}
// src/interop/packettracer.ts
var ir = {
	pc: "pc",
	laptop: "laptop",
	server: "server",
	printer: "printer",
	tabletpc: "tablet",
	pda: "phone",
	smartphone: "phone",
	ipphone: "phone",
	homevoip: "phone",
	analogphone: "phone",
	tv: "iot",
	wirelessenddevice: "laptop",
	wiredenddevice: "pc",
	thing: "iot",
	mcu: "iot",
	sbc: "iot"
};
function ar(e) {
	let t = e.toLowerCase().replace(/[\s_-]/g, "");
	return t === "accesspoint" || t === "wirelessrouter" ? "ap" : t === "asa" ? "firewall" : t === "router" ? "router" : t === "switch" || t === "bridge" ? "switch" : t === "multilayerswitch" ? "l3switch" : t === "hub" || t === "repeater" ? "hub" : ir[t] ?? null;
}
function or(e) {
	switch (e) {
		case "eStraightThrough": return { cable: "straight" };
		case "eCrossOver": return { cable: "crossover" };
		case "eFiber": return { cable: "fiber" };
		case "eSerialDCE": return {
			cable: "serial",
			dceAtFrom: !0
		};
		case "eSerialDTE": return {
			cable: "serial",
			dceAtFrom: !1
		};
		case "eConsole": return { cable: "console" };
		case "eAutoCable":
		case "": return { cable: "straight" };
		default: return null;
	}
}
function sr(e) {
	return G(e, "LINE").map((e) => e.text.replace(/\r/g, ""));
}
function cr(e) {
	return G(W(e, "DEVICES"), "DEVICE").map((e, t) => {
		let n = W(e, "ENGINE"), r = W(n, "TYPE"), i = q(n ?? e, "PORT"), a = i.find((e) => K(e, "IP")) ?? i.find((e) => K(e, "PORT_DHCP_ENABLE") === "true") ?? i[0], o = (e) => Number.isFinite(parseFloat(e)) ? parseFloat(e) : 0;
		return {
			index: t,
			engine: n ?? e,
			ref: K(n, "SAVE_REF_ID"),
			type: r?.text.trim() ?? "",
			model: r?.attrs.model ?? "",
			name: K(n, "NAME") || `Device${t}`,
			powered: K(n, "POWER") !== "false",
			x: o(K(e, "WORKSPACE/LOGICAL/X")),
			y: o(K(e, "WORKSPACE/LOGICAL/Y")),
			running: sr(W(n, "RUNNINGCONFIG")),
			startup: sr(W(n, "STARTUPCONFIG")),
			ip: K(a, "IP"),
			mask: K(a, "SUBNET"),
			dhcp: K(a, "PORT_DHCP_ENABLE") === "true",
			gateway: K(n, "GATEWAY") || K(a, "PORT_GATEWAY"),
			dns: K(n, "DNS_CLIENT/SERVER_IP") || K(a, "PORT_DNS")
		};
	});
}
function lr(e) {
	return G(W(e, "LINKS"), "LINK").map((e) => {
		let t = W(e, "CABLE"), n = G(t, "PORT"), r = G(t, "TYPE").at(-1)?.text.trim() || K(e, "TYPE");
		if (r === "eSerial") {
			let e = K(t, "DCEDEV"), i = K(t, "DCEPORT"), a = [K(t, "FROM"), K(t, "TO")].indexOf(e);
			e && a !== -1 && (!i || i === n[a]?.text.trim()) && (r = a === 0 ? "eSerialDCE" : "eSerialDTE");
		}
		return {
			from: K(t, "FROM"),
			fromPort: n[0]?.text.trim() ?? "",
			to: K(t, "TO"),
			toPort: n[1]?.text.trim() ?? "",
			cable: r
		};
	});
}
var ur = (e) => e.replace(/\d+/g, (e) => e.padStart(4, "0")), dr = /\b((?:Fast|Gigabit|TenGigabit|TwoGigabit|FortyGigabit)?Ethernet|Serial)(\d+(?:\/\d+)*)/g;
function fr(e, t) {
	let n = /* @__PURE__ */ new Set();
	for (let r of [...e, ...t]) for (let e of r.matchAll(dr)) n.add(e[1] + e[2]);
	return [...n];
}
function pr(e, t, n) {
	let r = /* @__PURE__ */ new Map(), i = e.ports.filter((e) => e.media !== "console").map((e) => e.name), a = (e) => i.includes(e);
	for (let e of t) a(e) && r.set(e, e);
	if (e instanceof I && e.layer3) for (let e of t) {
		if (r.has(e)) continue;
		let t = /^(?:Fast|Gigabit)Ethernet0\/(\d+)$/.exec(e);
		/^FastEthernet0\/\d+$/.test(e) && t && a(`GigabitEthernet1/0/${t[1]}`) ? r.set(e, `GigabitEthernet1/0/${t[1]}`) : /^GigabitEthernet0\/\d+$/.test(e) && t && a(`GigabitEthernet1/1/${t[1]}`) && r.set(e, `GigabitEthernet1/1/${t[1]}`);
	}
	else if (e instanceof I) for (let e of t) {
		if (r.has(e)) continue;
		let t = /^(?:Fast|Gigabit)Ethernet1\/0\/(\d+)$/.exec(e);
		t && a(`FastEthernet0/${t[1]}`) && r.set(e, `FastEthernet0/${t[1]}`);
		let n = /^GigabitEthernet1\/1\/(\d+)$/.exec(e);
		n && a(`GigabitEthernet0/${n[1]}`) && r.set(e, `GigabitEthernet0/${n[1]}`);
	}
	else if (e instanceof F) for (let n of t) !r.has(n) && /Ethernet/.test(n) && r.set(n, e.nic.name);
	let o = new Set(r.values()), s = e instanceof L ? new Set(e.fabric?.ports.map((e) => e.name.split("/")[0])) : /* @__PURE__ */ new Set(), c = t.filter((e) => !r.has(e) && !s.has(e.split("/")[0])).sort((e, t) => ur(e).localeCompare(ur(t)));
	for (let t of ["eth", "serial"]) {
		let a = i.filter((e) => !o.has(e) && !s.has(e.split("/")[0]) && (t === "serial" ? /^Serial/.test(e) : /Ethernet|^Port/.test(e)));
		for (let i of c.filter((e) => t === "serial" ? /^Serial/.test(e) : /Ethernet/.test(e))) {
			let s = a.shift();
			!s && t === "serial" && e instanceof L && n.has(i) && e.addSerialPort(i) && (s = i), s && (r.set(i, s), o.add(s));
		}
	}
	return r;
}
function mr(e, t) {
	return e.replace(dr, (e, n, r) => t.get(n + r) ?? e);
}
function hr(e, t) {
	let n = q(e.engine, "MODEL").filter((e) => /^(?:NM-ESW-16\d*|NM-16ESW(?:-[A-Z0-9]+)?)$/i.test(e.text.trim())), r = /* @__PURE__ */ new Map(), i = null;
	for (let e of t) {
		let t = e.trim();
		if (/^(?:!|interface |end$)/i.test(t) && (i = t.match(/^interface FastEthernet(\d{1,2})\/(\d{1,2})$/i)), !i || !/^switchport(?: |$)/i.test(t)) continue;
		let n = Number(i[1]), a = Number(i[2]);
		a >= 16 || (r.has(n) || r.set(n, /* @__PURE__ */ new Set()), r.get(n).add(a));
	}
	let a = [];
	for (let [e, t] of r) if (!(t.size !== 16 && (!n.length || n.length < r.size))) for (let t = 0; t < 16; t++) a.push("FastEthernet" + e + "/" + t);
	return a;
}
var gr = [
	/^!/,
	/^version\s/,
	/^end$/,
	/^Building configuration/,
	/^Current configuration/,
	/^\s*$/
];
function _r(e, t, n, r, i) {
	let a = new Cn(e);
	a.attach(() => {}), a.mode = "priv", a.input("configure terminal");
	let o = q(i.engine, "PORT"), s = !1;
	for (let [i, c] of t.entries()) {
		let l = c.trim();
		if (/^(?:!|interface |router |line |ip (?:route |nat (?:pool |inside source )|dhcp (?:pool |excluded-address |snooping(?:$| vlan ))|access-list )|access-list |end$)/i.test(l) && (s = !1, String(a.mode) !== "config" && (a.input("end"), a.input("configure terminal"))), gr.some((e) => e.test(l))) continue;
		let u = mr(l, n).replace(/^interface (Vlan|Port-channel)\s+(\d+)$/i, "interface $1$2");
		if (s) {
			r.unsupportedCommands.push({
				device: e.hostname,
				command: u
			});
			continue;
		}
		let d = a.buffer.length;
		a.input(u), r.configLines++;
		let f = /%\s*(Invalid|Incomplete|Ambiguous|Unrecognized|Unknown)/i.test(a.buffer.slice(d));
		if (f) r.unsupportedCommands.push({
			device: e.hostname,
			command: u
		});
		else if (e instanceof L) {
			let t = r.dormant ??= {
				cefOff: 0,
				pvstIdle: 0
			};
			/^no ipv6 cef$/i.test(u) && e.cfg.ipv6CefDisabled && t.cefOff++, /^spanning-tree mode pvst$/i.test(u) && e.cfg.pvstDefault && !e.fabric && t.pvstIdle++;
		}
		if (/^standby\b/i.test(u) && (f || /\b(?:authentication|msec|delay)\b/i.test(u)) && (e instanceof I || e instanceof L)) {
			let t = Number(/^standby\s+(\d+)\b/i.exec(u)?.[1] ?? 0);
			for (let n of a.ctx.ifaces) {
				e.cfg.standby ??= {};
				let r = e.cfg.standby[n] ??= {
					version: 1,
					groups: {}
				}, i = r.groups[t] ??= {};
				i.unsupported = !0;
			}
		}
		if (/^interface /i.test(u)) {
			if (s = f || ![
				"if",
				"range",
				"subif"
			].includes(String(a.mode)), s || u.includes(".")) continue;
			let n = e instanceof I && /^interface Vlan1$/i.test(u);
			if (!(e instanceof L) && !n) continue;
			let r = !1, c = null;
			for (let e = i + 1; e < t.length; e++) {
				let n = t[e].trim();
				if (/^(?:!|interface |router |end$)/i.test(n)) break;
				/^(?:no )?shutdown$/i.test(n) && (r = !0), c ??= n.match(/^ip address ([\d.]+) ([\d.]+)$/i);
			}
			if (!c || r) continue;
			if (n) {
				a.input("no shutdown");
				continue;
			}
			if (!/^interface (?:\w*Ethernet|Serial)/i.test(u)) continue;
			let l = o.filter((e) => K(e, "IP") === c[1] && K(e, "SUBNET") === c[2] && /serial/i.test(u) === /serial/i.test(K(e, "TYPE")));
			l.length === 1 && K(l[0], "POWER") === "true" && a.input("no shutdown");
		}
	}
	a.input("end"), a.detach();
}
function vr(e, t, n) {
	let r = /* @__PURE__ */ new Set(), i = /* @__PURE__ */ new Map();
	for (let a of t) {
		let t = e.devices.get("pt" + a.index), o = t instanceof L ? t.fabric : t;
		if (!(o instanceof I)) continue;
		let s = /* @__PURE__ */ new Map();
		i.set(o, s);
		let c = K(a.engine, "BUILD_IN_ADDR");
		if (_(c)) {
			let e = v(c);
			e !== "00:00:00:00:00:00" && !(parseInt(e.slice(0, 2), 16) & 1) && (o.cfg.stp.bridgeMac = e, C(e));
		}
		for (let e of a.running.length ? a.running : a.startup) {
			let t = /^spanning-tree vlan (\d{1,4}(?:[-,]\d{1,4})*) (?:priority (\d{1,5})|root (primary|secondary))$/i.exec(e.trim());
			if (!t || t[1].length > 256) continue;
			let i = t[2] ? Number(t[2]) : t[3].toLowerCase() === "primary" ? 24576 : 28672;
			if (!(i % 4096 || i > 61440)) {
				for (let e of Et(t[1])) if (!(e < 1 || e > 4094) && (s.set(e, i), r.add(e), r.size > 64)) {
					n.notes.push("PVST exceeds the 64-instance teaching limit. Per-VLAN forwarding is unverified.");
					return;
				}
			}
		}
	}
	if (r.size) for (let [e, t] of i) {
		e.cfg.stp.priority = t.get(1) ?? 32768;
		let n = {};
		for (let i of r) i in e.cfg.vlans && (n[i] = t.get(i) ?? 32768);
		e.cfg.stp.vlanPriorities = n;
	}
}
function yr(e, t, n, i) {
	if (!t.length) return;
	let a = [...e.devices.values()].flatMap((e) => (e instanceof F || e instanceof L || e instanceof I) && e.powered && e.dhcpServer?.enabled ? e.dhcpServer.pools : []), o = (e) => r(e) && !/^(?:0\.|127\.|169\.254\.|22[4-9]\.|23\d\.|24\d\.|25\d\.)/.test(e);
	for (let { host: e, entry: s, port: l } of t) {
		if (!e.nic.link) continue;
		let t = K(s.engine, "GATEWAY"), f = K(s.engine, "DNS_CLIENT/SERVER_IP"), m = K(l, "PORT_GATEWAY"), h = o(t) && o(f) && (!m || m === t) && K(l, "PORT_DNS") === f && a.some((e) => e.defaultRouter === t && e.dns === f && r(e.network) && c(e.mask) && p(t, e.network, e.mask) && t !== u(e.network, e.mask) && t !== d(e.network, e.mask));
		n.dhcpCandidates.push({
			device: e.id,
			evidence: h ? {
				gateway: t,
				dns: f
			} : void 0
		}), i === !0 || i === "restore" && h ? (n.notes.push(e.id + ": assumption: retry DHCP on conflicting client record." + (h ? " Saved gateway and DNS match pool options." : "")), e.ipConfig = {
			mode: "dhcp",
			ip: "",
			mask: "",
			gateway: "",
			dns: ""
		}, e.applyConfig()) : n.notes.push(e.id + ": DHCP client record conflicts with port flag. No lease assumed.");
	}
}
function br(e, t = "Imported lab", n = {}) {
	let i = U(e), a = W(i, "PACKETTRACER5") ?? i.children[0], o = W(a, "NETWORK");
	if (!o) throw Error("The file has no network in it.");
	let s = {
		sourceVersion: K(a, "VERSION"),
		devices: 0,
		links: 0,
		configLines: 0,
		skippedDevices: [],
		skippedLinks: [],
		unsupportedCommands: [],
		dhcpCandidates: [],
		wireless: [],
		notes: []
	}, l = [], u = cr(o), d = lr(o), f = new le(), p = /* @__PURE__ */ new Map(), m = u.filter((e) => ar(e.type)), h = Math.min(...m.map((e) => e.x), 0), g = Math.min(...m.map((e) => e.y), 0), y = /* @__PURE__ */ new Set();
	for (let e of u) {
		let t = ar(e.type);
		if (!t) {
			/power distribution|patch panel|wall mount|rack|shelf/i.test(e.type) ? s.notes.push("pt" + e.index + ": infrastructure only, excluded from the forwarding model.") : s.skippedDevices.push(`${e.name} (${e.model || e.type})`);
			continue;
		}
		let n = d.flatMap((t) => [t.from === e.ref || t.from === String(e.index) ? t.fromPort : "", t.to === e.ref || t.to === String(e.index) ? t.toPort : ""]).filter(Boolean), i = e.running.length ? e.running : e.startup, a = fr(i, n), o;
		t === "router" && (o = a.filter((e) => /Ethernet/.test(e)).length > 3 ? "isr" : "router");
		let u = e.name.replace(/\s+/g, "-");
		for (; y.has(u);) u += "_";
		y.add(u);
		let m = `pt${e.index}`;
		(t === "ap" || t === "firewall") && (o = e.type);
		let b = Fn(t, m, u, o);
		if (b instanceof L) {
			let t = hr(e, i);
			t.length && !b.installModule(t) && s.notes.push(m + ": unsupported switch module layout.");
		}
		b.x = Math.round(e.x - h + 80), b.y = Math.round(e.y - g + 80), b.powered = e.powered, f.add(b);
		let x = pr(b, a, /* @__PURE__ */ new Set([...n, ...i.flatMap((e) => {
			let t = /^interface\s+(Serial\d+(?:\/\d+){1,2})$/.exec(e.trim());
			return t ? [t[1]] : [];
		})]));
		if (b instanceof I || b instanceof L) {
			let e = {}, t = /* @__PURE__ */ new Set();
			for (let [n, r] of x) r in e && t.add(r), e[r] = n;
			for (let n of t) delete e[n];
			let n = Object.keys(e).filter((t) => t.startsWith("GigabitEthernet") && /^FastEthernet\d/.test(e[t]));
			n.length && (b.cfg.fastEthernetPorts = n, b.applyConfig()), (s.physicalPorts ??= {})[m] = e, b.loadPortNames(e);
		}
		if (p.set(e.ref || String(e.index), {
			pt: e,
			dev: b,
			map: x
		}), e.ref && p.set(String(e.index), {
			pt: e,
			dev: b,
			map: x
		}), b instanceof H && b.setPorts(n), b instanceof I) {
			if (b.layer3) {
				let t = q(e.engine, "PORT").map((e) => K(e, "TYPE")).filter((e) => /GigabitEthernet$/i.test(e) && !/TenGigabitEthernet$/i.test(e)), n = [...x].filter(([e, t]) => /^GigabitEthernet0\/\d+$/.test(e) && t.startsWith("GigabitEthernet1/1/"));
				n.length && t.length >= n.length && t.every((e) => /^eCopperGigabitEthernet$/i.test(e)) && n.every(([e]) => +e.split("/")[1] <= t.length) && (b.cfg.copperUplinks = n.map(([, e]) => e), s.notes.push(m + ": preserved " + n.length + " copper Gigabit uplink(s) from saved port types."));
			}
			for (let t of G(W(e.engine, "VLANS"), "VLAN")) {
				let e = Number(t.attrs.number);
				Number.isInteger(e) && e > 0 && e < 4095 && (b.cfg.vlans[e] ??= "VLAN" + String(e).padStart(4, "0"));
			}
			/^(?:2960|3560|3650)(?:-|$)/i.test(e.model) && (b.cfg.autoMdix = !0, s.notes.push(m + ": using model Auto-MDIX default, subject to port settings.")), b.applyConfig();
		}
		if (b instanceof L && b.fabric) for (let t of G(W(e.engine, "VLANS"), "VLAN")) {
			let e = Number(t.attrs.number);
			Number.isInteger(e) && e > 0 && e < 4095 && (b.fabric.cfg.vlans[e] ??= "VLAN" + String(e).padStart(4, "0"));
		}
		if (b instanceof Ie && i.length) {
			if (_r(b, i, x, s, e), /^(Router|Switch)$/i.test(b.hostname) && (b.hostname = u), e.startup.length) {
				let e = new Cn(b);
				e.attach(() => {}), e.mode = "priv", e.input("copy running-config startup-config"), e.input(""), e.detach();
			}
		} else if (b instanceof F) {
			e.type.toLowerCase() === "ipphone" && n.includes("Switch") && x.set("Switch", b.nic.name);
			let t = W(e.engine, "DHCP_CLIENT"), i = t ? q(t, "PORT_DATA_ENTRY") : [], a = q(e.engine, "PORT").filter((e) => K(e, "TYPE")), o = a.filter((e) => /Copper.*Ethernet/i.test(K(e, "TYPE"))), s = o.length === 1 ? K(o[0], "MACADDRESS") : "";
			if (_(s)) {
				let e = v(s);
				e !== "00:00:00:00:00:00" && !(parseInt(e.slice(0, 2), 16) & 1) && (b.nic.mac = e, C(e));
			}
			if (e.powered && !e.dhcp && !e.ip && !e.mask && a.length === 1 && o.length === 1 && K(o[0], "POWER") === "true" && i.length === 1 && K(i[0], "PORT") === b.nic.name && n.includes(b.nic.name) && l.push({
				host: b,
				entry: e,
				port: o[0]
			}), b.services) {
				let t = q(e.engine, "DHCP_SERVER").filter((e) => !!W(e, "POOLS"));
				b.services.dhcp.enabled = t.length === 1 && /^(1|true)$/i.test(K(t[0], "ENABLED")), b.services.dhcp.pools = t.length === 1 ? q(t[0], "POOL").map((e) => ({
					name: K(e, "NAME"),
					defaultRouter: K(e, "DEFAULT_ROUTER"),
					dns: K(e, "DNS_SERVER"),
					start: K(e, "START_IP"),
					mask: K(e, "MASK"),
					max: Number(K(e, "MAX_USERS"))
				})).filter((e) => r(e.start) && c(e.mask) && Number.isSafeInteger(e.max) && e.max > 0) : [], b.services.http.enabled = /^(1|true)$/i.test(K(e.engine, "HTTP_SERVER/ENABLED")), b.services.http.https = /^(1|true)$/i.test(K(e.engine, "HTTPS_SERVER/ENABLED")), b.syncServices();
			}
			b.ipConfig = e.dhcp ? {
				mode: "dhcp",
				ip: "",
				mask: "",
				gateway: "",
				dns: ""
			} : {
				mode: "static",
				ip: e.ip,
				mask: e.mask,
				gateway: e.gateway,
				dns: e.dns
			}, b.applyConfig();
		}
		s.devices++;
	}
	vr(f, u, s);
	for (let e of d) {
		let t = p.get(e.from), n = p.get(e.to), r = `${t?.pt.name ?? "?"} ${e.fromPort} ↔ ${n?.pt.name ?? "?"} ${e.toPort}`;
		if (!t || !n) {
			s.skippedLinks.push(`${r} (device not imported)`);
			continue;
		}
		let i = or(e.cable);
		if (!i) {
			s.skippedLinks.push(`${r} (${e.cable.replace(/^e/, "")} cable)`);
			continue;
		}
		let a = t.dev.port(t.map.get(e.fromPort) ?? e.fromPort), o = n.dev.port(n.map.get(e.toPort) ?? e.toPort);
		if (!a || !o || a.link || o.link) s.skippedLinks.push(`${r} (no matching port)`);
		else try {
			i.cable === "serial" && i.dceAtFrom === !1 ? f.connect(o, a, i.cable) : f.connect(a, o, i.cable), s.links++;
		} catch (e) {
			s.skippedLinks.push(`${r} (${e.message})`);
		}
	}
	let b = [...p.values()].filter((e, t, n) => n.findIndex((t) => t.dev === e.dev) === t).filter((e) => [...e.map].some(([e, t]) => e !== t));
	b.length && s.notes.push(`Interfaces were renamed to match OpenPacketLab models on: ${b.map((e) => e.dev.hostname).join(", ")}.`), s.wireless = rr(f, u, new Set(d.flatMap((e) => [e.from, e.to].map((e) => p.get(e)?.dev.id ?? ""))));
	for (let e of f.devices.values()) e instanceof H && e.radioMode === "boundary" && s.notes.push(e.id + ": wired topology only (" + e.model + "). Radio and firewall forwarding are unverified.");
	return s.wireless.length && s.notes.push("Wireless links are conditional on the recorded settings. Test RF reachability in the source lab."), yr(f, l, s, n.tryAmbiguousDhcp), {
		project: Ln(f, {
			name: t,
			description: `Imported from Packet Tracer ${s.sourceVersion}`.trim()
		}),
		report: s
	};
}
// src/interop/asaDhcp.ts
function xr(e) {
	let t = e.shift();
	if (t === "any" || t === "any4") return {
		ip: "0.0.0.0",
		mask: "0.0.0.0"
	};
	let n = t === "host" ? e.shift() : t, i = t === "host" ? "255.255.255.255" : e.shift();
	if (n && i && r(n) && c(i)) return {
		ip: n,
		mask: i
	};
}
function Sr(e, t) {
	return r(e) && !g(e) && !/^(0|127)\./.test(e) && p(e, t.ip, t.mask) && e !== u(t.ip, t.mask) && e !== d(t.ip, t.mask);
}
function Cr(e, t, n, r) {
	let [, i, a, o, s, ...c] = t.split(" ");
	if (a === "remark") return !0;
	if (a !== "extended" || !["permit", "deny"].includes(o)) return !1;
	let l = e.get(i) ?? [];
	if (e.set(i, l), s === "tcp" || s === (r ? "udp" : "icmp")) return !0;
	if (s !== (r ? "icmp" : "udp") && s !== "ip") return !1;
	let u = xr(c), d = xr(c);
	if (!u || !d) return !1;
	let f = c[1] === "bootps" ? 67 : Number(c[1]);
	return c.length && (s !== "udp" || c.length !== 2 || c[0] !== "eq" || !/^(?:bootps|\d{1,5})$/.test(c[1]) || f < 1 || f > 65535 || !n && f !== 67) ? !1 : (l.push({
		permit: o === "permit",
		source: u,
		destination: d,
		dstPort: c.length ? f : void 0
	}), !0);
}
function wr(e, t, n, i, a) {
	function o(e) {
		let t = e.payload;
		return a ? t.kind === "ipv4" && t.protocol === "icmp" && t.payload.kind === "icmp" && (t.payload.type === "echo-request" || t.payload.type === "echo-reply") && !!t.payload.echoData && a.data.has(t.payload.echoData) : i ? t.kind === "ipv4" && t.protocol === "udp" && t.payload.kind === "udp" && t.payload.data.kind === "raw" && i.has(t.payload.data.text) : Tr(e);
	}
	let s = /* @__PURE__ */ new Map(), l = /* @__PURE__ */ new Map(), d = /* @__PURE__ */ new Set(), f = /* @__PURE__ */ new Map(), m = /* @__PURE__ */ new Map(), h = [], g = "";
	if (!t.length || t.length > 2048) return;
	for (let e of t) {
		let t = e.trim().replace(/\s+/g, " ");
		if (!t || /^(?:!|:)/.test(t)) {
			g = "";
			continue;
		}
		let [o, p, _, v, y, b] = t.split(" ");
		if (/^(?:ASA Version |hostname |names$|description |telnet timeout |ssh timeout |end$)/.test(t)) continue;
		if (/^interface (Ethernet\d+\/\d+|Vlan\d+)$/.test(t)) {
			if (g = p, l.has(g)) return;
			l.set(g, {});
			continue;
		}
		let x = l.get(g);
		if (t === "shutdown" && x) d.add(g);
		else if (!(t === "no shutdown" && x)) {
			if (/^switchport access vlan \d+$/.test(t) && g.startsWith("Ethernet")) {
				if (s.has(g) || +v < 1 || +v > 4094) return;
				s.set(g, "Vlan" + v);
			} else {
				if (x && g.startsWith("Vlan")) {
					if (t === "no nameif" && !x.name || t === "no security-level" && x.security === void 0) continue;
					if (/^nameif [\w.-]+$/.test(t) && !x.name) {
						x.name = p;
						continue;
					}
					if (/^security-level \d+$/.test(t) && +p <= 100 && x.security === void 0) {
						x.security = +p;
						continue;
					}
					if (/^ip address \S+ \S+$/.test(t) && !x.address && r(_) && c(v)) {
						x.address = {
							ip: _,
							mask: v
						};
						continue;
					}
				}
				if (o === "access-list") {
					if (!Cr(f, t, !!i, !!a)) {
						n.reason = "acl";
						return;
					}
				} else if (/^access-group \S+ in interface \S+$/.test(t)) {
					if (m.has(y)) {
						n.reason = "acl";
						return;
					}
					m.set(y, p);
				} else if (/^route \S+ \S+ \S+ \S+( \d+)?$/.test(t)) {
					let e = b === void 0 ? 1 : +b;
					if (!r(_) || !c(v) || !r(y) || u(_, v) !== _ || e < 1 || e > 254 || h.some((e) => e.network === _ && e.mask === v)) {
						n.reason = "route";
						return;
					}
					h.push({
						iface: p,
						network: _,
						mask: v,
						nextHop: y,
						ad: e
					});
				} else if (!/^dhcpd (?:auto_config \S+|enable)$/.test(t)) return;
			}
		}
	}
	if (n.reason = "interfaces", !e.powered || e.ports.length !== 2) return;
	let _ = [];
	for (let t of e.ports) {
		let e = s.get(t.name);
		if (!e || !t.link || d.has(e) || d.has(t.name)) return;
		let n = l.get(e);
		if (!n?.name || n.security === void 0 || !n.address || !Sr(n.address.ip, n.address)) return;
		_.push({
			port: t,
			name: n.name,
			address: n.address,
			security: n.security
		});
	}
	if (_[0].name === _[1].name || _[0].security === _[1].security || [...l.values()].filter((e) => e.name).length !== 2 || _.some((e, t) => p(_[1 - t].address.ip, e.address.ip, e.address.mask)) || (n.reason = "acl", m.size !== 2 || _.some((e) => !f.has(m.get(e.name) ?? "")))) return;
	n.reason = "route";
	for (let e of h) {
		let t = _.find((t) => t.name === e.iface);
		if (!t || !e.nextHop || e.nextHop === t.address.ip || !Sr(e.nextHop, t.address)) return;
	}
	let v = _.map(({ port: t, address: r, name: i }) => ({
		...r,
		name: i,
		mac: t.mac,
		isUp: () => t.isUp,
		output(r) {
			if (r.payload.kind === "ipv4") {
				if (!o(r) || !t.isUp) return;
				n.forwarded++;
			}
			e.send(t, r);
		}
	})), y = new de(e, !0, () => v);
	y.staticRoutes = h, y.hooks.filter = (e, t, r) => {
		if (e === "out") return !0;
		if (r.payload.kind !== (a ? "icmp" : "udp")) return !1;
		let i = r.payload.kind === "udp" ? r.payload.dstPort : void 0, o = f.get(m.get(t.name)).find((e) => (e.dstPort === void 0 || e.dstPort === i) && p(r.src, e.source.ip, e.source.mask) && p(r.dst, e.destination.ip, e.destination.mask));
		return o?.permit || (n.denied++, a && r.payload.kind === "icmp" && r.payload.echoData && a.denied.add(r.payload.echoData)), !!o?.permit;
	};
	let b = e.receive.bind(e);
	e.receive = (e, t) => {
		let n = v[_.findIndex((t) => t.port === e)];
		if (!n?.isUp() || t.vlan !== void 0) return b(e, t);
		if (t.payload.kind === "arp") return y.receive(n, t);
		if (t.payload.kind !== "ipv4" || !o(t)) return b(e, t);
		let r = y.lookup(t.payload.dst);
		if (!r || r.iface === n || y.isLocalIp(t.payload.dst)) return b(e, t);
		y.receive(n, t);
	}, n.status = "modeled", !i && !a && (n.reason = "relay-only");
}
function Tr(e) {
	let t = e.payload;
	if (t.kind !== "ipv4" || t.protocol !== "udp" || t.payload.kind !== "udp") return !1;
	let n = t.payload;
	return n.srcPort !== 67 || n.dstPort !== 67 || n.data.kind !== "dhcp" || !n.data.relayIp ? !1 : ["discover", "request"].includes(n.data.type) ? t.src === n.data.relayIp : t.dst === n.data.relayIp;
}
function Er(e, t) {
	let n = [];
	return G(W(t, "DEVICES"), "DEVICE").forEach((t, r) => {
		let i = W(t, "ENGINE");
		if (K(i, "TYPE").toLowerCase() !== "asa") return;
		let a = e.devices.get("pt" + r);
		if (!(a instanceof H) || a.kind !== "firewall") return;
		let o = {
			device: a.id,
			status: "unsupported",
			reason: "configuration",
			forwarded: 0,
			denied: 0
		};
		n.push(o), wr(a, G(W(i, "RUNNINGCONFIG"), "LINE").map((e) => e.text), o);
	}), n;
}
function Dr(e, t, n) {
	let r = /* @__PURE__ */ new Set();
	return G(W(t, "DEVICES"), "DEVICE").forEach((t, i) => {
		let a = W(t, "ENGINE");
		if (K(a, "TYPE").toLowerCase() !== "asa") return;
		let o = e.devices.get("pt" + i);
		if (!(o instanceof H) || o.kind !== "firewall") return;
		let s = {
			device: o.id,
			status: "unsupported",
			reason: "configuration",
			forwarded: 0,
			denied: 0
		};
		wr(o, G(W(a, "RUNNINGCONFIG"), "LINE").map((e) => e.text), s, n), s.status === "modeled" && r.add(o.id);
	}), r;
}
function Or(e, t) {
	let n = {
		data: /* @__PURE__ */ new Set(),
		denied: /* @__PURE__ */ new Set()
	};
	return G(W(t, "DEVICES"), "DEVICE").forEach((t, r) => {
		let i = W(t, "ENGINE");
		if (K(i, "TYPE").toLowerCase() !== "asa") return;
		let a = e.devices.get("pt" + r);
		if (!(a instanceof H) || a.kind !== "firewall") return;
		let o = {
			device: a.id,
			status: "unsupported",
			reason: "configuration",
			forwarded: 0,
			denied: 0
		};
		wr(a, G(W(i, "RUNNINGCONFIG"), "LINE").map((e) => e.text), o, void 0, n);
	}), n;
}
// scripts/teaching/probes.ts
var kr = class {
	remaining = 4e4;
	end;
	constructor(e = 1e400) {
		this.end = Math.min(Date.now() + 1800, e);
	}
	get limited() {
		return this.remaining <= 0 || Date.now() >= this.end;
	}
	until(e, t, n) {
		let r = e.time + t;
		for (; !n() && e.time < r && !this.limited;) this.remaining -= e.runUntil(Math.min(r, e.time + 100), Math.min(this.remaining, 800));
	}
};
function Ar(e) {
	return !!e && r(e) && !/^(?:0\.|127\.|169\.254\.|255\.)/.test(e);
}
function jr(e) {
	let t = e.dhcp.lease;
	return e.dhcp.state === "bound" && !!t && Ar(t.ip) && t.ip === e.active.ip;
}
function Mr(e) {
	let t = /* @__PURE__ */ new Map();
	return {
		byMac: t,
		stop: e.on((e) => {
			if (e.type !== "delivered" || e.tx.status !== "delivered") return;
			let n = e.tx.frame.payload;
			if (n.kind !== "ipv4" || n.payload.kind !== "udp" || n.payload.data.kind !== "dhcp") return;
			let r = n.payload.data;
			if (!r.relayIp || r.type !== "discover") return;
			let i = t.get(r.clientMac) ?? /* @__PURE__ */ new Set();
			i.size <= 16 && i.add(n.dst), t.set(r.clientMac, i);
		})
	};
}
function Nr(e, t) {
	let n = /* @__PURE__ */ new Map(), r = (e) => !t && e instanceof H && e.radioMode !== "bridged";
	for (let t of e.devices.values()) {
		if (n.has(t.id) || r(t)) continue;
		let e = [t];
		n.set(t.id, t.id);
		for (let i of e) for (let a of i.ports) {
			if (!a.link || a.link.cable === "console") continue;
			let i = a.link.other(a).device;
			n.has(i.id) || r(i) || (n.set(i.id, t.id), e.push(i));
		}
	}
	return n;
}
function Pr(e, t, n, r, i) {
	let a = t.filter((e) => e.ipConfig.mode === "dhcp"), o = [...e.devices.values()].filter((e) => (e instanceof F || e instanceof L || e instanceof I || e instanceof H) && e.powered && !!e.dhcpServer?.enabled && e.dhcpServer.bindings.size + e.dhcpServer.pools.length > 0), s = a.filter((e) => !jr(e) && e.powered && e.nic.isUp).slice(0, 3), c = /* @__PURE__ */ new Map(), l = e.on((e) => {
		if (e.type !== "tx" && e.type !== "delivered") return;
		let t = e.tx.frame.payload;
		if (t.kind !== "ipv4" || t.payload.kind !== "udp" || t.payload.data.kind !== "dhcp") return;
		let n = t.payload.data, r = n.type === "discover" || n.type === "request", i = r ? e.tx.from : e.tx.to;
		if (r ? e.type !== "tx" : e.type !== "delivered" || e.tx.status !== "delivered") return;
		let a = s.find((e) => e.id === i && e.nic.mac === n.clientMac && e.dhcp.xid === n.xid);
		if (!a) return;
		c.get(a)?.xid !== n.xid && c.set(a, {
			xid: n.xid,
			dora: []
		});
		let o = c.get(a).dora;
		o.length < 8 && o.push(n.type);
	});
	try {
		for (let e of s) e.renew();
		n.until(e, 5400, () => s.every(jr));
	} finally {
		l(), i.stop();
	}
	let u = Nr(e, !0), d = Nr(e, !1), f = /* @__PURE__ */ new Map();
	for (let e of o) for (let t of e.stack.interfaces()) t.ip && f.set(t.ip, f.has(t.ip) ? null : e.id);
	let p = a.map((t) => {
		let a = jr(t) ? t.dhcp.lease : void 0, s = a ? o.filter((n) => {
			let r = n.dhcpServer?.bindings.get(t.nic.mac);
			return !!r && r.ip === a.ip && r.expires > e.time && !!a.server && n.stack.isLocalIp(a.server);
		}) : [], l = s.length === 1 ? s[0].id : void 0, p = [...i.byMac.get(t.nic.mac) ?? []], m = p.flatMap((e) => f.get(e) || []), h = !a && p.length > 0 && p.length <= 16 && m.length === p.length && m.every((e) => u.get(e) === u.get(t.id) && d.get(e) !== d.get(t.id)), g = l ? "verified" : a ? "bound" : n.limited || !t.powered || !t.nic.isUp || h ? "incomplete" : "unbound", _ = r.get(t.id);
		return {
			device: t.id,
			inferred: !!_,
			optionsMatch: _ && a ? _.gateway === a.router && _.dns === a.dns : void 0,
			server: l,
			ip: a?.ip,
			gateway: a?.router,
			relay: a?.relay,
			relayTargets: [...new Set(m)].slice(0, 16),
			boundaryLimited: h,
			exchange: [...t.dhcp.exchange],
			status: g,
			link: t.powered && t.nic.isUp,
			conflict: !!t.ipConflict,
			dora: c.get(t)?.dora ?? []
		};
	});
	return {
		clients: a.length,
		bound: a.filter(jr).length,
		verified: p.filter((e) => e.status === "verified").length,
		inferred: p.filter((e) => e.inferred).length,
		inferredVerified: p.filter((e) => e.status === "verified" && e.optionsMatch && !e.conflict).length,
		unbound: p.filter((e) => e.status === "unbound").length,
		incomplete: p.filter((e) => e.status === "incomplete").length,
		boundaryLimited: p.filter((e) => e.boundaryLimited).length,
		retried: s.length,
		probes: p.sort((e, t) => t.dora.length - e.dora.length)
	};
}
var Fr = 12;
function Ir(e) {
	return Ar(e) && /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(e);
}
function Lr(e) {
	return Ar(e) && !Ir(e) && parseInt(e, 10) < 224 && !/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(e);
}
function Rr(e, t, n) {
	return e.cfg.nat.statics.some((e) => !e.proto && e.inside === t) || e.cfg.nat.rules.some((r) => e.acl.matches(r.acl, {
		kind: "ipv4",
		id: 0,
		src: t,
		dst: n,
		ttl: 32,
		protocol: "icmp",
		payload: {
			kind: "icmp",
			type: "echo-request",
			code: 0,
			ident: 1,
			seq: 1
		}
	}));
}
function zr(e, t, n, r, i, a) {
	let o = [], s = [], c = [], l = (e) => {
		let n = t.stack.lookup(e);
		if (!n) return "unknown";
		if (i) return t.cfg.interfaces[n.iface.name]?.nat;
		if (Ir(e) && Ir(n.iface.ip) && n.route.prefix > 0) return "inside";
		if (Lr(e) && Lr(n.iface.ip)) return "outside";
	};
	for (let e of n) {
		if (r.limited) return [];
		if (a.get(e.id) !== a.get(t.id) || !e.powered || !e.nic.isUp || !Ar(e.active.ip) || e.ipConflict || e.ipConfig.mode === "dhcp" && !jr(e)) continue;
		let n = l(e.active.ip);
		n === "outside" ? s.push({
			id: e.id,
			ip: e.active.ip,
			http: !!e.services?.http.enabled
		}) : Ar(e.active.gateway) && (n === "inside" ? o.push(e) : i && n === "unknown" && c.push(e));
	}
	if (s.sort((e, t) => Number(Lr(t.ip)) - Number(Lr(e.ip)) || Number(t.http) - Number(e.http)), !s.length) {
		for (let n of e.devices.values()) if (n !== t && n instanceof L && n.powered && !r.limited && a.get(n.id) === a.get(t.id)) for (let e of n.stack.activeIfs()) Ar(e.ip) && t.stack.lookup(e.ip)?.route.code === "C" && l(e.ip) === "outside" && s.push({
			id: n.id,
			ip: e.ip,
			http: !1
		});
	}
	let d = s.slice(0, 4), f = [], p = /* @__PURE__ */ new Set();
	for (let e of o.length ? o : c) {
		if (r.limited) return [];
		let { ip: n, mask: i, gateway: a } = e.active;
		if (p.has(n)) continue;
		let s = d.find((t) => t.ip !== n && e.stack.lookup(t.ip)?.nextHop === a);
		if (!s) continue;
		let c = Rr(t, n, s.ip);
		if ((o.length || c) && (p.add(n), f.push({
			source: e,
			target: s,
			subnet: u(n, i) + "/" + i,
			match: c
		}), !o.length)) break;
	}
	let m = f.find((e) => e.match) ?? f[0];
	if (!m) return [];
	let h = [m], g = f.find((e) => e.match !== m.match && e.subnet !== m.subnet) ?? f.find((e) => e.match !== m.match);
	g && h.push(g);
	let _ = new Set(h.map((e) => e.subnet));
	for (let e of f) {
		if (h.length >= Fr) break;
		_.has(e.subnet) || (_.add(e.subnet), h.push(e));
	}
	return h;
}
function Br(e, t, { source: n, target: r }, i, a, o) {
	let s = n.active.ip, c = r.ip, l = t.natTable.length, u = /* @__PURE__ */ new Map(), d, f = !1, p = !1, m = !1, h, g = n.stack.newEchoIdent(), _ = 0, v = [], y, b = e.on((e) => {
		if (e.type === "drop" && y) {
			let t = e.drop.frame.payload;
			if (t.kind === "ipv4" && t.payload.kind === "icmp" && t.payload.seq === _ && t.dst === c && (u.has(t.id) || t.src === s && t.payload.ident === g) && y.observedDrops.length < 8) {
				let t = e.drop.reason, n = /ARP/i.test(t) ? "arp" : /access list/i.test(t) ? "acl" : /route/i.test(t) ? "route" : /TTL/.test(t) ? "ttl" : "other";
				y.observedDrops.push({
					device: e.drop.device,
					cause: n
				});
			}
			return;
		}
		if (e.type !== "tx") return;
		let r = e.tx.frame.payload;
		if (r.kind !== "ipv4" || r.dst !== c) return;
		let i = r.payload, o = i.kind === "icmp" && a === "icmp" && i.type === "echo-request" && i.seq === _ ? i.ident : i.kind === "tcp" && a === "http" && i.dstPort === 80 ? i.srcPort : void 0;
		o !== void 0 && (e.tx.from === n.id && r.src === s && (a === "http" || o === g) && u.set(r.id, o), y && u.has(r.id) && y.txDevices.length < 50 && y.txDevices.push(e.tx.from), e.tx.from === t.id && u.has(r.id) && (y && (y.traversed = !0), f = !0, r.src !== s && t.natTable.some((e) => e.insideLocal === s && e.insideGlobal === r.src && (e.proto === "any" || e.proto === r.protocol && e.insideLocalPort === u.get(r.id) && e.insideGlobalPort === o)) && (d = r.src, y && (y.translated = !0))));
	});
	try {
		if (a === "icmp") for (_ = 1; _ <= 5 && !p && !i.limited; _++) m = !1, y = {
			seq: _,
			traversed: !1,
			translated: !1,
			reply: !1,
			complete: !1,
			txDevices: [],
			observedDrops: []
		}, v.push(y), n.stack.sendEcho(c, {
			ident: g,
			seq: _,
			timeout: 900,
			ttl: 20
		}, (e) => {
			m = !0, p = e.kind === "reply" && e.from === c;
		}), i.until(e, 910, () => m), y.reply = p, y.complete = m;
		else n.stack.tcpRequest(c, 80, "GET / HTTP/1.0\r\n\r\n", (e) => {
			if (m = !0, e.ok) {
				let t = /^HTTP\/\d\.\d (\d{3})/.exec(e.data);
				h = t ? Number(t[1]) : void 0, p = h !== void 0;
			}
		}, 4200), i.until(e, 4210, () => m);
	} finally {
		b();
	}
	let x = a === "icmp" && p ? v.some((e) => e.reply && e.translated) : !!d, S = m ? x ? p ? "translated_reply" : "translated_only" : p ? "reply_only" : "unverified" : "incomplete";
	return {
		device: t.id,
		source: n.id,
		target: r.id,
		attempt: o,
		protocol: a,
		from: s,
		to: c,
		reply: p,
		code: h,
		traversed: a === "icmp" && p ? v.some((e) => e.reply && e.traversed) : f,
		translated: x,
		echoes: v,
		before: l,
		after: t.natTable.length,
		global: d,
		status: S
	};
}
function Vr(e, t = /* @__PURE__ */ new Map(), n = Mr(e), r) {
	let i = new kr(r), a = [...e.devices.values()].filter((e) => e instanceof F), o = Pr(e, a, i, t, n), s = Nr(e, !0), c = [...e.devices.values()].filter((e) => e instanceof L), l = new Set(c.filter((e) => !!e.cfg.nat.rules.length || !!e.cfg.nat.statics.length || Object.values(e.cfg.interfaces).some((e) => e.nat))), u = [], d = [], f = [], p = [], m = (e, t) => {
		f.push(e.id), p.push({
			device: e.id,
			reason: t
		});
	};
	for (let t of [...l, ...c.filter((e) => !l.has(e))]) {
		let n = t.stack.activeIfs(), r = l.has(t);
		if (!r && !(n.some((e) => Ir(e.ip)) && n.some((e) => Lr(e.ip)))) continue;
		let o = (e) => n.some((n) => t.cfg.interfaces[n.name]?.nat === e), c = i.limited || u.length >= Fr ? "budget" : t.powered ? r && !o("outside") ? "no_active_outside" : r && !o("inside") ? "no_active_inside" : "" : "powered_off", d = c ? [] : zr(e, t, a, i, r, s);
		d.length ? u.push({
			router: t,
			pairs: d
		}) : (r || i.limited || c === "budget") && m(t, i.limited ? "budget" : c || "no_endpoint_pair");
	}
	let h = u.length + f.length;
	for (let t = 0; t < Fr; t++) {
		for (let [n, { router: r, pairs: a }] of u.entries()) {
			let o = a[t];
			if (!o) continue;
			if (i.limited || d.length >= Fr) {
				t || m(r, "budget");
				continue;
			}
			d.push(Br(e, r, o, i, "icmp", t + 1));
			let s = t === 0 ? u.length - n - 1 : 0;
			o.target.http && !i.limited && d.length + s < Fr && d.push(Br(e, r, o, i, "http", t + 1));
		}
		if (i.limited || d.length >= Fr) break;
	}
	return {
		dhcp: o,
		nat: {
			routers: h,
			probes: d,
			skipped: f,
			reasons: p
		},
		limited: i.limited || p.some((e) => e.reason === "budget")
	};
}
// scripts/teaching/ospf.ts
function Hr(e, t = {}) {
	let n = /* @__PURE__ */ new Map();
	for (let t of e) {
		if (!t.powered || !t.cfg.routing.ospf) continue;
		let e = t.routing.routerId();
		for (let { iface: r } of t.routing.ospfIfs()) {
			if (t.routing.ospfPassive(r.name)) continue;
			let i = e + "|" + r.ip;
			n.set(i, n.has(i) ? null : {
				peerDevice: t.id,
				peerIface: r.name
			});
		}
	}
	return e.flatMap((e) => {
		let r = e.cfg.routing.ospf;
		if (!r) return [];
		let i = e.routing, a = i.ospfIfs(), o = [...i.ospfNeighbors.values()].filter((e) => e.state === "FULL"), s = new Set(e.stack.dynamic.get("ospf")), c = new Set(e.stack.forwarding ? e.stack.routingTable() : []), l = /* @__PURE__ */ new Map();
		for (let e of i.ospfCandidates) {
			let t = e.network + "/" + e.prefix, n = l.get(t) ?? {
				destination: t,
				metric: e.metric,
				candidates: 0,
				selected: 0,
				installed: 0
			};
			n.candidates++, s.has(e) && n.selected++, c.has(e) && n.installed++, l.set(t, n);
		}
		return [{
			device: e.id,
			limit: r.maximumPaths ?? 6,
			limitSource: r.maximumPaths === void 0 ? "teaching-default" : "configured",
			matchingInterfaces: a.length,
			passiveInterfaces: a.filter(({ iface: e }) => i.ospfPassive(e.name)).length,
			areas: new Set(a.map((e) => e.area)).size,
			full: o.length,
			distinctPeers: new Set(o.map((e) => e.rid)).size,
			rejections: i.ospfRejections(),
			rejectedPeers: i.rejectedOspfPeers().slice(0, 16).map(({ iface: r, reason: i, rid: a, src: o }) => {
				let s = n.get(a + "|" + o);
				return {
					iface: r,
					reason: i,
					...s,
					sourcePort: t[e.id]?.[r],
					peerSourcePort: s ? t[s.peerDevice]?.[s.peerIface] : void 0
				};
			}),
			groups: [...l.values()].filter((e) => e.candidates > 1)
		}];
	});
}
// scripts/teaching/radius.ts
var Ur = 12, Wr = 2048;
function Gr(e, t) {
	let n = [], i = /* @__PURE__ */ new Map(), a = /* @__PURE__ */ new Set(), o = /* @__PURE__ */ new Set(), s = /* @__PURE__ */ new Map(), c = [], l = !1, u = !1, d = !1, f = !1, p = "", m = "", h = "";
	function g() {
		f && o.add(h || "default"), f = !1, h = p = "";
	}
	for (let t of G(W(e, "RUNNINGCONFIG"), "LINE")) {
		if (/^\s*username\s+\S+/i.test(t.text)) {
			u = !0;
			continue;
		}
		if (/^\s*radius-server\s+host\b/i.test(t.text)) {
			let e = /^\s*radius-server\s+host\s+(\S+)\s+auth-port\s+(\d{1,5})(?:\s|$)/i.exec(t.text);
			e && r(e[1]) && +e[2] > 0 && +e[2] <= 65535 && !/^(?:0|127|22[4-9]|23\d|24\d|25\d)\./.test(e[1]) ? c.push({
				ip: e[1],
				port: +e[2]
			}) : d = !0;
			continue;
		}
		if (!/^\s*(?:aaa|no|ip|radius|line|login|interface|crypto\s+map|!|end|exit)(?:\s|$)/i.test(t.text)) continue;
		let e = t.text.trim().replace(/\s+/g, " "), o;
		(e === "!" || /^(?:exit|end|interface |line )/i.test(e)) && g(), /^aaa new-model$/i.test(e) ? l = !0 : /^(?:no (?:username|aaa|radius-server|crypto map)|radius server |aaa group server radius|ip radius source-interface .+ )/i.test(e) ? d = !0 : (o = /^aaa authentication login (\S+) (.+)$/i.exec(e)) ? n.length < Wr ? n.push({
			name: o[1],
			methods: o[2]
		}) : d = !0 : (o = /^ip radius source-interface (\S+)$/i.exec(e)) ? m = o[1] : (o = /^interface (\S+)$/i.exec(e)) ? p = o[1] : p && (o = /^ip address ([\d.]+) [\d.]+$/i.exec(e)) ? s.set(p, o[1]) : /^line /i.test(e) ? f = !0 : f && (o = /^login authentication (\S+)$/i.exec(e)) ? h = o[1] : f && /^login local$/i.test(e) ? f = !1 : (o = /^crypto map (\S+) client authentication list (\S+)$/i.exec(e)) ? i.set(o[1], o[2]) : p && (o = /^crypto map (\S+)$/i.exec(e)) && a.add(o[1]);
	}
	g();
	let _ = new Set([...a].map((e) => i.get(e))), v = /* @__PURE__ */ new Map();
	for (let e of n) v.set(e.name, (v.get(e.name) ?? 0) + 1);
	let y = [], b = s.get(m);
	for (let [e, r] of n.entries()) {
		if (!/\bgroup radius\b/i.test(r.methods)) continue;
		let n = /\blocal(?:-case)?$/i.test(r.methods), i = o.has(r.name), a = _.has(r.name), s = {
			device: t,
			list: e + 1,
			fallback: n,
			local: u,
			users: !1,
			entry: i ? a ? "both" : "line" : a ? "vpn" : "unused",
			path: "unknown",
			service: "unknown",
			accept: "untested",
			reject: "untested",
			timeout: "untested"
		}, f = l && s.entry !== "unused" && !d && v.get(r.name) === 1 && (!m || !!b) && c.length === 1 && /^group radius(?: local(?:-case)?)?$/i.test(r.methods);
		if (y.push({
			row: s,
			target: f ? c[0] : void 0,
			source: b
		}), y.length > Ur) break;
	}
	return y;
}
var Kr = (e) => e.events <= 0 || Date.now() >= e.end;
function qr(e, t, { row: n, target: i, source: a }, o, s, c, l) {
	let u = e.devices.get(n.device);
	if (!i || !(u instanceof L || u instanceof I) || !u.powered) return;
	let d = u.stack, { ip: f, port: p } = i;
	if (a && !u.stack.activeIfs().some((e) => e.ip === a)) return;
	let m = [...e.devices.values()].filter((e) => (e instanceof L || e instanceof I || e instanceof F) && e.stack.isLocalIp(f)), h = m[0];
	if (m.length !== 1 || !(h instanceof F) || h.kind !== "server" || !/^pt\d+$/.test(h.id)) return;
	n.server = h.id;
	let g = W(W(t[+h.id.slice(2)], "ENGINE"), "ACS_SERVER");
	if (!g) return;
	let _ = K(g, "ENABLED"), v = K(g, "RADIUS_SETTINGS/AUTH_PORT"), y = W(g, "ACS_CLIENTS");
	if (n.users = G(W(g, "USERS"), "USER").length > 0, !h.powered || /^(?:0|false)$/i.test(_)) n.service = "off";
	else if (!/^(?:1|true)$/i.test(_) || !/^\d+$/.test(v) || !y) return;
	else +v !== p && (n.service = "port");
	let b = G(y, "CLIENT"), x = new Set(b.filter((e) => /^radius$/i.test(K(e, "SERVER_TYPE"))).map((e) => K(e, "HOST_IP")).filter(r)), S = b.every((e) => !!K(e, "SERVER_TYPE") && r(K(e, "HOST_IP"))), C = 50160 + l;
	if (u.stack.udp.has(C) || h.stack.udp.has(p)) return;
	let w = u.stack.lookup(f), T = !1, E = !1, D = !1, O = !1, k = !1, A = "", j = "", ee = e.on((t) => {
		if (t.type !== "delivered" || t.tx.status !== "delivered") return;
		let r = t.tx.frame.payload;
		if (!(r.kind === "arp" ? t.tx.from === n.device && r.targetIp === w?.nextHop : r.kind === "ipv4" && r.payload.kind === "udp" && r.payload.data.kind === "raw" && o.has(r.payload.data.text))) return;
		let i = e.devices.get(t.tx.to);
		i instanceof H && i.kind === "firewall" && /^pt\d+$/.test(i.id) && (n.boundary ??= i.id, s.has(i.id) || (T = !0));
	});
	h.stack.udp.set(p, (e, t) => {
		if (e.dst !== f || t.data.kind !== "raw" || t.data.text !== A || (O = E = !0, n.service === "off" || n.service === "port")) return;
		let r = x.has(e.src) ? "ready" : S ? "client" : "unknown";
		n.service !== "unknown" && n.service !== r && (T = !0), n.service = r, n.service === "ready" && j && h.stack.sendUdp(e.src, p, t.srcPort, {
			kind: "raw",
			text: j
		});
	}), u.stack.udp.set(C, (e, t) => {
		j && O && e.src === f && t.srcPort === p && t.data.kind === "raw" && t.data.text === j && (k = D = !0);
	});
	function M(t) {
		O = k = !1, o.clear(), A = "AAA-test-" + l + "-" + t, j = t === "silence" ? "" : A + "-reply", o.add(A), j && o.add(j);
		for (let t = 0; t < 4 && !Kr(c); t++) {
			d.sendUdp(f, C, p, {
				kind: "raw",
				text: A
			}, { src: a });
			let t = e.time + 700;
			for (; !k && e.time < t && !Kr(c);) c.events -= e.runUntil(Math.min(t, e.time + 80), Math.min(800, c.events));
			if (k || O && (!j || n.service !== "ready")) break;
		}
		return k;
	}
	try {
		if (n.users && M("accept") && (n.accept = "permit"), M("reject") && (n.reject = "deny"), M("silence"), T || Kr(c)) {
			n.path = "limited", n.accept = n.reject = "untested";
			return;
		}
		n.path = D ? "roundtrip" : E ? "oneway" : "unreached", n.timeout = n.fallback ? n.local ? "local" : "empty" : "deny";
	} finally {
		o.clear(), ee(), u.stack.udp.delete(C), h.stack.udp.delete(p);
	}
}
function Jr(e, t) {
	if (e.length > 41943040 || /<!DOCTYPE|<!ENTITY/i.test(e) || !/aaa\s+authentication\s+login\b/i.test(e)) return [];
	let n = U(e), r = W(W(n, "PACKETTRACER5") ?? n.children[0], "NETWORK"), i = G(W(r, "DEVICES"), "DEVICE");
	if (!r || i.length > 512) return [];
	let a = [];
	for (let [e, n] of i.entries()) {
		let r = W(n, "ENGINE"), i = t.devices.get("pt" + e);
		if (r && (i instanceof L || i instanceof I) && a.push(...Gr(r, i.id)), a.length > Ur) break;
	}
	if (!a.length) return [];
	let o = /* @__PURE__ */ new Set(), s = Dr(t, r, o), c = {
		events: 65e3,
		end: Date.now() + 2e3
	}, l = [];
	for (let e of a.slice(0, Ur)) qr(t, i, e, o, s, c, l.length), l.push(e.row);
	return a.length > Ur && (l[11].overflow = !0), l;
}
// scripts/teaching/vpnInside.ts
function Yr(e, t, n, i, a) {
	let o = [], s = /* @__PURE__ */ new Map();
	for (let t of e.devices.values()) if (t instanceof F || t instanceof L || t instanceof I) for (let e of t.stack.interfaces()) e.ip && s.set(e.ip, (s.get(e.ip) ?? 0) + 1);
	for (let a of e.devices.values()) {
		if (!(a instanceof F) || !a.powered || !a.nic.isUp || ![
			"pc",
			"server",
			"laptop"
		].includes(a.kind)) continue;
		let { ip: e, mask: c } = a.active;
		if (!e || !c || e === i || !r(e) || s.get(e) !== 1 || !/^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(e) || e === u(e, c) || e === d(e, c)) continue;
		let l = t.stack.lookup(e);
		l && l.route.prefix && l.iface.name !== n.name && !l.iface.pointToPoint && (n.ip && n.mask && p(e, n.ip, n.mask) || o.push(a));
	}
	let c = o.filter((e) => e.kind === "server").sort((e, t) => +(e.id === a) - (t.id === a)), l = o.filter((e) => e.kind !== "server");
	return [.../* @__PURE__ */ new Set([
		c[0],
		l[0],
		...c,
		...l
	])].filter(Boolean).slice(0, 3);
}
function Xr(e, t, n, r, i, a, o, s = "baseline") {
	let c = Array.from(crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16)), (e) => e.toString(16).padStart(2, "0")).join(""), l = {
		target: i.id,
		kind: i.kind === "server" ? "server" : "host",
		state: "limited",
		sent: 0,
		arrived: 0,
		replies: 0,
		nonce: c
	}, u = i.active.ip, d = t.stack.newEchoIdent(), f = /* @__PURE__ */ new Set(), p = /* @__PURE__ */ new Set(), m = !1, h = !1, g = !1, _ = !1, v = !1, y = !1, b = [], x = (e) => e.payload.kind === "icmp" && e.payload.echoData === c, S = () => o.events <= 0 || Date.now() >= o.deadline;
	a.data.add(c);
	try {
		for (let t of e.devices.values()) {
			if (!(t instanceof L || t instanceof I || t instanceof F && t === i)) continue;
			let e = t.stack.hooks, n = e.filter;
			b.push(() => {
				e.filter = n;
			}), e.filter = (e, a, o) => {
				let s = n?.(e, a, o) ?? !0, c = o.payload;
				if (!x(o) || c.kind !== "icmp") return s;
				if (!s) return m = !0, !1;
				if (t instanceof L || t instanceof I) {
					let n = t instanceof L ? t.cfg.interfaces[a.name] : t.cfg.svis[Number(a.name.replace(/^Vlan/, ""))], r = e === "in" ? n?.aclIn : n?.aclOut;
					r && !Object.hasOwn(t.cfg.acls, r) && (h = !0, l.missingFilter ??= {
						device: t.id,
						port: a.name,
						direction: e
					});
				}
				return t === i && e === "in" && c.type === "echo-request" && o.dst === u && o.src === r && c.ident === d && c.seq >= 1 && c.seq <= l.sent && f.add(c.seq), !0;
			};
		}
		let C = t.stack.hooks, w = C.consumeForward;
		if (b.push(() => {
			C.consumeForward = w;
		}), s === "exempt" && C.postRoute) {
			let e = C.postRoute;
			b.push(() => {
				C.postRoute = e;
			}), C.postRoute = (t, i, a) => {
				let o = a.payload;
				return t && t.name !== n.name && i.name === n.name && x(a) && o.kind === "icmp" && o.type === "echo-reply" && o.ident === d && f.has(o.seq) && a.src === u && a.dst === r ? (v = !0, a) : e(t, i, a);
			};
		}
		C.consumeForward = (e, i, a) => {
			let o = a.payload;
			return !x(a) || o.kind !== "icmp" || o.type !== "echo-reply" ? w?.(e, i, a) ?? !1 : e.name === n.name || !f.has(o.seq) || i.name !== n.name ? !0 : a.src !== u || a.dst !== r || o.ident !== d ? (g = !0, _ = t.natTable.some((e) => !e.static && e.proto === "icmp" && e.insideLocal === u && e.insideGlobal === a.src && e.insideLocalPort === d && e.insideGlobalPort === o.ident && e.outside === r && a.dst === r), !0) : (y = !0, !h && !p.size && (p.add(o.seq), l.echo = o.echoData, l.replySeq = o.seq), !0);
		};
		for (let i = 1; i <= (s === "baseline" ? 2 : 1) && !S(); i++) {
			let s = t.stack.lookup(u);
			if (!s || !s.route.prefix || s.iface.name === n.name) {
				l.state = s ? "via-wan" : "no-route";
				break;
			}
			let _ = {
				kind: "ipv4",
				id: A(),
				src: r,
				dst: u,
				protocol: "icmp",
				ttl: 64,
				payload: {
					kind: "icmp",
					type: "echo-request",
					code: 0,
					ident: d,
					seq: i,
					echoData: c,
					size: 16
				}
			};
			l.sent++, t.stack.receive(n, {
				uid: E(),
				src: "02:00:00:00:00:01",
				dst: n.mac,
				type: "ipv4",
				payload: _
			});
			let v = e.time + 1400;
			for (; e.time < v && !S() && !m && !g && !y && !a.denied.has(c);) o.events -= e.runUntil(Math.min(v, e.time + 100), Math.min(500, o.events));
			if (l.arrived = f.size, l.replies = p.size, l.replies) {
				l.state = "reply";
				break;
			}
			if (g) {
				l.state = "translated";
				break;
			}
			if (y) {
				l.state = "limited";
				break;
			}
			if (m || a.denied.has(c)) {
				l.state = "blocked";
				break;
			}
			l.state = S() || h ? "limited" : l.arrived ? "return" : "timeout";
		}
	} finally {
		a.data.delete(c), a.denied.delete(c);
		for (let e of b.reverse()) e();
	}
	if (s === "baseline" && _ && l.state === "translated" && !S()) {
		let s = Xr(e, t, n, r, i, a, o, "exempt"), c = Xr(e, t, n, r, i, a, o, "restored");
		s.row.sent && c.row.sent && s.bypassed && !S() && (l.patControl = {
			exempt: s.row.state === "reply" ? "reply" : s.seenReply ? "limited" : "other",
			restored: c.observedPat ? "translated" : "other"
		});
	}
	return {
		row: l,
		observedPat: _,
		bypassed: v,
		seenReply: y
	};
}
function Zr(e, t, n, r, a, o, c, l, u) {
	let d = i(a.last) - i(a.first) + 1, f = i(r) - i(a.first);
	if (d < 1 || d > 65536 || f < 0 || f >= d) return;
	let p = Yr(e, t, n, r, u).map((i) => Xr(e, t, n, r, i, c, l).row);
	return {
		capacity: d,
		slot: f,
		prefix: o ? s(o) : 0,
		probes: p
	};
}
// scripts/teaching/vpn.ts
var Qr = /^(?:Vlan|Loopback|FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Port-channel)\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?$/i, $r = (e) => !!e && r(e) && !/^(0|127)\./.test(e) && i(e) < 0xe0000000;
function ei(e) {
	return e === "aes" || e === "aes 128" ? "aes128" : e === "aes 192" ? "aes192" : e === "aes 256" ? "aes256" : e === "des" || e === "3des" ? e : "unknown";
}
function ti(e) {
	return e === "sha" || e === "sha1" ? "sha1" : e === "md5" || e === "sha256" || e === "sha384" || e === "sha512" ? e : "unknown";
}
function ni(e) {
	let t = {
		cipher: "unknown",
		auth: "unknown",
		group: 0,
		hash: "unknown"
	}, n = {
		ike: "unknown",
		...t
	}, r = /* @__PURE__ */ new Set(), i = !1;
	for (let { text: a } of e) {
		if (/^\s*(?:no\s+crypto\s+isakmp|crypto\s+ikev2)\b/i.test(a)) return {
			ike: "unknown",
			...t
		};
		if (/^\s*crypto\s+isakmp\s+policy\b/i.test(a)) {
			let e = /^\s*crypto\s+isakmp\s+policy\s+(\d{1,5})\s*$/i.exec(a);
			if (!e || +e[1] < 1 || +e[1] > 1e4) return {
				ike: "unknown",
				...t
			};
			if (n.ike === "v1" || r.size > 0) return {
				ike: "v1",
				...t
			};
			i = !0, n.ike = "v1";
			continue;
		}
		if (!i || !/\S/.test(a) || /^\s*lifetime\s+\d+\s*$/i.test(a)) continue;
		let e = /^\s*(encr(?:yption)?|hash|authentication|group)\s+(\S+(?:\s+\d+)?)\s*$/i.exec(a);
		if (!e) {
			/^\s*(?:no\s+)?hash\b/i.test(a) && (n.ike = "unknown"), i = !1;
			continue;
		}
		let o = e[1].toLowerCase().replace("encryption", "encr"), s = r.has(o) ? "" : e[2].toLowerCase().replace(/\s+/g, " ");
		r.add(o), o === "encr" && (n.cipher = ei(s)), o === "hash" && (n.hash = ti(s), n.hash === "unknown" && (n.ike = "unknown")), o === "authentication" && (n.auth = s === "pre-share" ? "psk" : /^rsa-(sig|encr)$/.test(s) ? "rsa" : "unknown"), o === "group" && (n.group = /^(?:1|2|5|14|15|16|19|20|21|24)$/.test(s) ? +s : 0);
	}
	return n;
}
function ri(e) {
	let t = {
		esp: "unknown",
		integrity: "unknown"
	};
	if (!e) return t;
	let n = e.split(/ (?=esp-)/);
	if (n.length !== 2) return t;
	let r = n.find((e) => /^esp-(des|3des|aes(?: 128| 192| 256)?)$/.test(e)), i = n.find((e) => /^esp-(sha|sha1|sha256|sha384|sha512|md5)-hmac$/.test(e));
	return r && i ? {
		esp: ei(r.slice(4)),
		integrity: ti(i.slice(4, -5))
	} : t;
}
function ii(e) {
	let t = [], n = [], r = [], i = /* @__PURE__ */ new Map(), a = /* @__PURE__ */ new Map(), o = /* @__PURE__ */ new Map(), s = /* @__PURE__ */ new Map(), c = [], l = /* @__PURE__ */ new Set(), u = /* @__PURE__ */ new Set(), d = "", f, p, m = !1, h = !1, g = G(W(e, "RUNNINGCONFIG"), "LINE");
	for (let e of g) {
		if (!/^\s*(?:!|aaa |crypto |ip local pool |ip access-list |access-list |pool |acl |split-tunnel |netmask |interface |set |match |exit\b|end\b|no (?:crypto|aaa|ip local pool)\b)/i.test(e.text) || /^\s*crypto\s+isakmp\s+key\b/i.test(e.text)) continue;
		let g = e.text.trim().replace(/\s+/g, " ");
		/^(?:!$|exit$|end$|interface |crypto |ip |access-list |aaa )/i.test(g) && (f = void 0, p = void 0, /^crypto map \S+$/i.test(g) || (d = ""));
		let _;
		if (_ = /^interface (\S+)$/i.exec(g)) d = _[1];
		else if (/^aaa new-model$/i.test(g)) m = !0;
		else if (_ = /^aaa authentication login (\S+) (.+)$/i.exec(g)) c.push(_[1]);
		else if (_ = /^aaa authorization network (\S+) local$/i.exec(g)) l.add(_[1]);
		else if (_ = /^ip local pool (\S+) (\S+)(?: (\S+))?$/i.exec(g)) s.has(_[1]) && (h = !0), s.set(_[1], {
			first: _[2],
			last: _[3] ?? _[2]
		});
		else if (_ = /^crypto isakmp client configuration group (\S+)$/i.exec(g)) p = { name: _[1] }, r.push(p);
		else if (p && (_ = /^pool (\S+)$/i.exec(g))) p.pool && (p.complex = !0), p.pool = _[1];
		else if (p && (_ = /^netmask (\S+)$/i.exec(g))) p.mask && (p.complex = !0), p.mask = _[1];
		else if (p && /^(?:acl|split-tunnel) /i.test(g)) p.complex = !0;
		else if (_ = /^(?:access-list|ip access-list (?:extended|standard)) (\S+)(?: |$)/i.exec(g)) u.add(_[1]);
		else if (_ = /^crypto ipsec transform-set (\S+) (.+)$/i.exec(g)) {
			o.has(_[1]) && (h = !0);
			let e = _[2].toLowerCase();
			o.set(_[1], {
				canonical: e.split(" ").sort().join(" "),
				declared: ri(e)
			});
		} else if (_ = /^crypto (dynamic-map|map) (\S+) (\d{1,5})(?: ipsec-isakmp(?: dynamic (\S+))?)?$/i.exec(g)) {
			if (+_[3] < 1 || +_[3] > 65535) {
				h = !0;
				continue;
			}
			let e = _[1].toLowerCase() === "dynamic-map";
			f = {
				tag: _[2],
				sequence: +_[3],
				transforms: [],
				template: _[4]
			}, !e && !/ ipsec-isakmp\b/i.test(g) && (f.complex = !0), (e ? n : t).push(f);
		} else if (_ = /^crypto map (\S+) (client authentication list (\S+)|isakmp authorization list (\S+)|client configuration address respond)$/i.exec(g)) {
			let e = i.get(_[1]) ?? {};
			_[3] ? (e.login && (e.complex = !0), e.login = _[3]) : _[4] ? (e.authorization && (e.complex = !0), e.authorization = _[4]) : e.respond = !0, i.set(_[1], e);
		} else d && (_ = /^crypto map (\S+)$/i.exec(g)) ? (a.has(d) && (h = !0), a.set(d, _[1])) : f && (_ = /^match address (\S+)$/i.exec(g)) ? (f.selector && (f.complex = !0), f.selector = _[1]) : f && (_ = /^set peer (\S+)$/i.exec(g)) ? (f.peer && (f.complex = !0), f.peer = _[1]) : f && (_ = /^set transform-set (.+)$/i.exec(g)) ? (f.transforms.length && (f.complex = !0), f.transforms = _[1].split(" ")) : /^(?:no |crypto (?:dynamic-map|map) )/i.test(g) && (h = !0);
		if (t.length > 64 || r.length > 64 || n.length > 64 || c.length > 2048) {
			h = !0;
			break;
		}
	}
	let _ = ni(g);
	return {
		maps: t,
		templates: n,
		groups: r,
		profiles: i,
		bindings: a,
		transforms: o,
		pools: s,
		login: c,
		localAuth: l,
		selectors: u,
		aaa: m,
		partial: h,
		ike: _
	};
}
function ai(e, t, n) {
	let r = t.pool && e.pools.get(t.pool);
	if (!r || !$r(r.first) || !$r(r.last) || t.complex) return;
	let { mask: o } = t;
	if (o && (o === "0.0.0.0" || !c(o) || u(r.first, o) !== u(r.last, o))) return;
	let s = i(r.first), l = i(r.last);
	for (let e = s; e <= Math.min(l, s + 511); e++) {
		let t = a(e);
		if (!n.has(t) && $r(t) && (!o || t !== u(t, o) && t !== d(t, o))) return t;
	}
}
function oi(e, t, n, r, i) {
	let a = [...t.bindings].filter(([, e]) => e === n.tag), o = a.length === 1 && Qr.test(a[0][0]) ? a[0][0] : void 0, s = Object.entries(r[e.id] ?? {}).filter(([, e]) => e.toLowerCase() === o?.toLowerCase()), c = o && s.length <= 1 ? e.stack.ifByName(s[0]?.[0] ?? o) : void 0, l = t.templates.filter((e) => e.tag === n.template), u = l.length === 1 ? l[0] : n, d = t.profiles.get(n.tag), f = n.template ? d ? "remote" : "dynamic" : "site", p = f === "remote" && t.groups.length === 1 ? t.groups[0] : void 0, m = !!p && !!ai(t, p, i), h = f === "remote" && t.aaa && !!d?.login && !d.complex && t.login.filter((e) => e === d.login).length === 1, g = u.transforms.length > 0 && u.transforms.every((e) => t.transforms.has(e)), _ = u.selector, v = _ ? t.selectors.has(_) ? Object.hasOwn(e.cfg.acls, _) && e.cfg.acls[_]?.type === "extended" ? "ok" : "unknown" : "missing" : "absent", y = {
		device: e.id,
		sequence: n.sequence,
		kind: f,
		applied: a.length > 0,
		ready: !1,
		acl: v,
		transforms: g,
		aaa: h,
		pool: m,
		state: "indeterminate",
		path: !1,
		trials: [],
		control: [],
		...o ? { port: o } : {},
		...h ? { loginList: t.login.indexOf(d.login) + 1 } : {}
	}, b = t.partial || n.complex || u.complex || l.length > 1 || t.maps.some((e) => e !== n && e.tag === n.tag) || f === "remote" && (t.groups.length > 1 || d?.complex || p?.complex) || v === "unknown";
	if (f === "remote" && o && !b && l.length === 1 && !n.transforms.length) {
		let e = u.transforms.length === 1 ? t.transforms.get(u.transforms[0]) : void 0;
		y.profile = {
			...t.ike,
			...e?.declared ?? ri()
		};
	}
	return !y.applied && !t.partial ? y.state = "draft" : !c || b || !e.stack.forwarding ? y.state = "indeterminate" : !e.powered || !c.isUp() ? y.state = "down" : !$r(c.ip) || !g || v === "missing" || f === "site" && (!u.peer || !_) || n.template && !l.length || f === "remote" && !(h && m && d?.respond && d.authorization && t.localAuth.has(d.authorization)) ? y.state = "incomplete" : (f === "site" && $r(u.peer) || f === "remote" && !_ && !u.peer && !n.transforms.length && !n.peer && !n.selector) && (y.ready = !0), {
		row: y,
		router: e,
		conf: t,
		policy: u,
		tag: n.tag,
		iface: c,
		group: p
	};
}
function si(e, t, n, r) {
	let { router: i, iface: a } = t;
	if (!a?.ip || i.stack.lookup(n)?.iface.name !== a.name) return !1;
	for (let t = 0; t < 2; t++) {
		if (r.events <= 0 || Date.now() >= r.deadline) return;
		let t = !1, o = !1;
		i.stack.sendEcho(n, {
			src: a.ip,
			ident: i.stack.newEchoIdent(),
			timeout: 1100
		}, (e) => {
			t = !0, o = e.kind === "reply" && e.from === n;
		});
		let s = e.time + 1150;
		for (; !t && e.time < s;) {
			if (r.events <= 0 || Date.now() >= r.deadline) return;
			r.events -= e.runUntil(Math.min(e.time + 100, s), Math.min(r.events, 500));
		}
		if (o) return !0;
	}
	return !1;
}
function ci(e, t) {
	let { row: n, conf: r } = e;
	if (!n.port) return;
	let i = new Map(r.bindings);
	i.delete(n.port);
	for (let e of [
		r.bindings,
		i,
		new Map(r.bindings)
	]) n.trials.push(+t(e, !1)), n.control.push(+t(e, !0));
}
function li(e, t, n) {
	let { row: r, conf: i, group: a } = e;
	if (!a) return;
	let o = (n, a, o) => {
		let s = i.groups.find((e) => e.name === a);
		return !r.port || n.get(r.port) !== e.tag || !r.ready || !r.path || !o || !s ? !1 : !!ai(i, s, t);
	};
	ci(e, (e, t) => o(e, t ? a.name + "-unassigned" : a.name, !0)), r.state = "no-client";
	let s = n.filter((e) => e.device === r.device && e.list === r.loginList && (e.entry === "vpn" || e.entry === "both"));
	if (s.length !== 1) return;
	let c = s[0], l = (e) => e === void 0 ? -1 : +o(i.bindings, a.name, e);
	r.gated = [
		l(c.accept === "permit" || void 0),
		l(c.reject !== "deny" && void 0),
		l(c.timeout === "empty" || c.timeout === "deny" ? !1 : void 0)
	];
}
function ui(e, t) {
	return {
		kind: "ipv4",
		id: 1,
		src: e,
		dst: t,
		ttl: 64,
		protocol: "icmp",
		payload: {
			kind: "icmp",
			type: "echo-request",
			code: 0,
			ident: 1,
			seq: 1
		}
	};
}
function di(e) {
	return e.router.stack.interfaces().filter((t) => t.name !== e.iface?.name && t.isUp() && $r(t.ip) && !t.pointToPoint).slice(0, 12).map((e) => e.ip);
}
function fi(e, t, n) {
	return !!e.policy.selector && e.router.acl.matches(e.policy.selector, ui(t, n));
}
function pi(e, t, n) {
	let { router: r } = e, i = r.cfg.nat;
	return i.statics.some((e) => e.inside === t || e.global === n) || i.rules.some((e) => !Object.hasOwn(r.cfg.acls, e.acl) || r.acl.matches(e.acl, ui(t, n)));
}
function mi(e, t) {
	let { row: n } = e, r = new Set(e.policy.transforms.map((t) => e.conf.transforms.get(t)?.canonical));
	if (!t.policy.transforms.some((e) => r.has(t.conf.transforms.get(e)?.canonical))) return;
	let i = di(e), a = di(t);
	if (i.length && a.length) for (let r of i) for (let i of a) {
		if (r === i || !fi(e, r, i) || !fi(t, i, r) || pi(e, r, i) || pi(t, i, r) || e.router.stack.lookup(i)?.iface.name !== e.iface.name || t.router.stack.lookup(r)?.iface.name !== t.iface.name) continue;
		let a = t.iface.ip;
		ci(e, (o, s) => {
			let c = s ? a : i;
			return !!n.port && o.get(n.port) === e.tag && t.row.applied && fi(e, r, c) && fi(t, c, r);
		}), n.control.some(Boolean) || (n.state = "matched");
		return;
	}
}
function hi(e, t, n = {}, r = []) {
	if (e.length > 41943040 || /<!DOCTYPE|<!ENTITY/i.test(e) || !/crypto\s+map\s/i.test(e)) return [];
	let i = U(e), a = W(W(i, "PACKETTRACER5") ?? i.children[0], "NETWORK"), o = G(W(a, "DEVICES"), "DEVICE");
	if (!a || !o.length || o.length > 512) return [];
	let s = [...t.devices.values()].filter((e) => e instanceof L), c = /* @__PURE__ */ new Set();
	for (let e of t.devices.values()) if (e instanceof L || e instanceof F || e instanceof I || e instanceof H) {
		for (let t of e.stack.interfaces()) t.ip && c.add(t.ip);
		if (e instanceof L || e instanceof I) for (let t of Object.values(e.cfg.standby ?? {})) for (let e of Object.values(t.groups)) e.ip && c.add(e.ip);
		if (e instanceof L) for (let t of e.cfg.nat.statics) c.add(t.global);
	}
	let l = [];
	for (let [e, r] of o.entries()) {
		let i = t.devices.get("pt" + e), a = W(r, "ENGINE");
		if (!(i instanceof L) || !a) continue;
		let o = ii(a);
		for (let e of o.maps) if (l.push(oi(i, o, e, n, c)), l.length > 12) break;
		if (l.length > 12) break;
	}
	l.length > 12 && (l.length = 12, l[11].row.overflow = !0);
	let u = {
		events: 26e3,
		deadline: Date.now() + 1900
	}, d;
	for (let e of l) {
		let { row: n, router: i, iface: o, policy: f } = e;
		if (n.ready && o) {
			if (u.events <= 0 || Date.now() >= u.deadline) {
				l[l.length - 1].row.overflow = !0;
				break;
			}
			if (n.kind === "remote") {
				let f = i.port(o.name)?.peer;
				if (!f || !(f.device instanceof L)) continue;
				let p = f.device.stack.ifByName(f.name)?.ip;
				if (!$r(p) || f.device === i || s.filter((e) => e.stack.interfaces().some((e) => e.ip === p)).length !== 1) continue;
				n.peer = f.device.id;
				let m = si(t, e, p, u);
				if (m === void 0) {
					l[l.length - 1].row.overflow = !0;
					break;
				}
				if (!m) {
					n.state = "unreachable";
					continue;
				}
				if (n.path = !0, li(e, c, r), n.gated?.[0] === 1 && e.group?.pool && n.trials.join() === "1,0,1" && !n.control.some(Boolean)) {
					let s = ai(e.conf, e.group, c), l = e.conf.pools.get(e.group.pool), f = r.find((e) => e.device === n.device && e.list === n.loginList)?.server;
					s && l && (d ??= Or(t, a), n.inside = Zr(t, i, o, s, l, e.group.mask, d, u, f));
				}
			} else if (n.kind === "site") {
				if (i.stack.isLocalIp(f.peer)) continue;
				let r = s.filter((e) => e !== i && e.stack.interfaces().some((e) => e.ip === f.peer));
				if (!r.length) {
					n.state = "no-peer";
					continue;
				}
				if (r.length !== 1) continue;
				let a = r[0];
				n.peer = a.id;
				let c = si(t, e, f.peer, u);
				if (c === void 0) {
					l[l.length - 1].row.overflow = !0;
					break;
				}
				if (!c) {
					n.state = "unreachable";
					continue;
				}
				n.path = !0;
				let d = l.filter((e) => e.router === a && e.row.ready && e.row.kind === "site" && e.iface?.ip === f.peer && e.policy.peer === o.ip);
				!d.length && !l[11]?.row.overflow ? n.state = "no-peer" : d.length === 1 && mi(e, d[0]);
			}
		}
	}
	return l.map((e) => e.row);
}
// scripts/teaching/access.ts
function gi(e, t, n, r, i) {
	let a = Date.now() + 9e3, o = (n = !1) => {
		let { net: r } = zn(structuredClone(t));
		if (n) {
			let t = U(e);
			Er(r, W(W(t, "PACKETTRACER5") ?? t.children[0], "NETWORK"));
		}
		let i = 25e4;
		for (; r.time < 24e4 && i > 0 && Date.now() < a;) i -= r.runUntil(Math.min(24e4, r.time + 1e4), Math.min(5e3, i));
		if (r.time < 24e4 || i <= 0 || Date.now() >= a) throw Error("access budget");
		return r;
	}, s = [], c = [], l = !r;
	if (r) {
		if (i.radius) try {
			s = Jr(e, o());
		} catch {
			l = !0;
		}
		if (i.vpn) try {
			c = hi(e, o(!0), n, s);
		} catch {
			l = !0;
		}
	}
	return {
		radius: s,
		vpn: c,
		limited: l || i.radius && !s.length || i.vpn && !c.length || s.some((e) => e.overflow || e.path === "limited") || c.some((e) => e.overflow)
	};
}
// scripts/teaching/evaluate.ts
var _i = (e) => ({
	code: e.code,
	subtype: e.subtype ?? "",
	destination: e.network + "/" + e.prefix,
	via: e.nextHop ?? "",
	out: e.iface ?? "",
	metric: e.metric,
	ad: e.ad
}), vi = (e) => e.filter((e) => e.code !== "L").map(_i).sort((e, t) => JSON.stringify(e).localeCompare(JSON.stringify(t)));
function yi(e, t = !1, n = !1, r) {
	if (e.length > 41943040 || /<!DOCTYPE|<!ENTITY/i.test(e)) throw Error("format");
	let i = U(e), a = W(W(i, "PACKETTRACER5") ?? i.children[0], "NETWORK"), o = G(W(a, "DEVICES"), "DEVICE").length, s = G(W(a, "LINKS"), "LINK").length;
	if (!o || o > 512 || s > 512) throw Error("size");
	let { project: c, report: l } = br(e, "Teaching copy", { tryAmbiguousDhcp: t }), u = {
		radius: !1,
		vpn: !1
	};
	if (!t && !n && !r) for (let e of G(W(a, "DEVICES"), "DEVICE")) for (let t of G(W(W(e, "ENGINE"), "RUNNINGCONFIG"), "LINE")) /^\s*aaa\s+authentication\s+login\s+\S+\s+.*\bgroup\s+radius\b/i.test(t.text) && (u.radius = !0), /^\s*crypto\s+(?:dynamic-)?map\s+/i.test(t.text) && (u.vpn = !0);
	let d = u.radius || u.vpn ? structuredClone(c) : void 0, { net: f } = zn(c), p = Er(f, a), m = Mr(f), h = [...f.devices.values()];
	if (r) {
		let e = h.filter((e) => e instanceof L && !!(e.cfg.nat.rules.length || e.cfg.nat.statics.length)), i = e[0];
		if (t || n || e.length !== 1 || i.id !== r.device || i.cfg.nat.rules.length !== 1 || !i.cfg.nat.rules[0].overload || i.cfg.nat.statics.length || i.natTable.length || Object.values(i.cfg.interfaces).filter((e) => e.nat === "outside").length !== 1) throw Error("ambiguous PAT");
		i.cfg.nat.rules = [];
	}
	let g = h.filter((e) => e instanceof F && e.ipConfig.mode === "dhcp"), _ = h.filter((e) => e instanceof L || e instanceof I && e.layer3);
	if (n) for (let e of _) e instanceof I && (e.stack.dropOnArpMiss = !0);
	let v = () => _.map((e) => ({
		device: e.id,
		forwarding: e.stack.forwarding,
		powered: e.powered,
		routes: e.stack.forwarding ? vi(e.stack.routingTable()) : []
	})), y = 0, b = "", x = [], S = 25e4;
	for (let e of [
		45e3,
		12e4,
		18e4,
		24e4
	]) {
		if (r) for (; f.time < e && y < S;) {
			if (Date.now() >= r.deadline) throw Error("PAT budget");
			y += f.runUntil(Math.min(e, f.time + 1e4), Math.min(S - y, 2e3));
		}
		else y += f.runUntil(e, S - y);
		let t = v(), n = JSON.stringify(t);
		if (x.push({
			ms: Math.floor(f.time),
			unchanged: n === b,
			routes: t.reduce((e, t) => e + t.routes.length, 0),
			clientLeases: g.filter((e) => e.dhcp.state === "bound" && e.dhcp.lease && e.dhcp.lease.ip === e.active.ip).length
		}), b = n, y >= S) break;
	}
	let C = y >= S || f.time < 24e4, w = v(), T = !C && x.slice(-2).every((e) => e.unchanged), E = _.map((e) => ({
		device: e.id,
		routes: vi(e.routing.ospfCandidates ?? [])
	})), D = l.physicalPorts ?? {}, O = Hr(_, D), k = _.flatMap((e) => e.standby.rows().map((t) => ({
		device: e.id,
		...t,
		sourcePort: D[e.id]?.[t.name],
		tracking: t.tracking.map((t) => ({
			...t,
			sourcePort: D[e.id]?.[t.iface]
		}))
	}))), A = _.flatMap((e) => e.standby.diagnostics().map((t) => ({
		device: e.id,
		...t,
		sourcePort: D[e.id]?.[t.name]
	}))), j = h.flatMap((e) => e instanceof I ? e.etherChannels().map((t) => ({
		device: e.id,
		group: t.group,
		routed: t.routed,
		protocol: t.protocol,
		up: t.port.isUp,
		stp: t.port.stpState,
		issues: t.port.diagnostics(),
		members: t.members.map((t) => ({
			port: t.port.name,
			sourcePort: D[e.id]?.[t.port.name],
			state: t.state,
			reason: t.reason,
			mode: e.portCfg(t.port).channelMode,
			peer: t.port.peer?.device.id,
			peerPort: t.port.peer?.name,
			peerSourcePort: t.port.peer && D[t.port.peer.device.id]?.[t.port.peer.name]
		}))
	})) : []), ee = new Map(l.dhcpCandidates.flatMap(({ device: e, evidence: t }) => t ? [[e, t]] : []));
	C && m.stop();
	let M = C ? null : Vr(f, ee, m, r?.deadline), te = h.flatMap((e) => (e instanceof I || e instanceof F || e instanceof L || e instanceof H) && e.dhcpServer?.enabled ? [...e.dhcpServer.bindings.values()].filter((e) => e.expires > f.time).map((t) => ({
		server: e.id,
		ip: t.ip
	})) : []), ne = h.filter((e) => e instanceof H).map((e) => ({
		device: e.id,
		kind: e.kind
	})), re = [...f.links.values()].filter((e) => e.cable !== "wireless"), N = Array.from({ length: o }, (e, t) => "pt" + t).filter((e) => !f.devices.has(e)), ie = l.dhcpCandidates.map((e) => e.device), ae = {
		hsrp: /^standby /i,
		channels: /^(?:channel-group|channel-protocol|lacp|pagp) /i,
		dhcp: /^ip dhcp /i,
		nat: /^ip nat /i,
		ospf: /^(?:(?:ip |router )?ospf |(?:network .* area |maximum-paths |auto-cost |default-information originate))/i
	}, P = {
		cefOff: l.dormant?.cefOff ?? 0,
		pvstIdle: l.dormant?.pvstIdle ?? 0,
		identity: 0,
		vpn: 0,
		telephony: 0,
		platform: 0,
		ospfv3: 0,
		qos: 0,
		other: 0
	}, oe = new Set(l.unsupportedCommands.filter((e) => /^(?:telephony-service|ephone(?:-dn)? )/i.test(e.command)).map((e) => e.device));
	for (let { device: e, command: t } of l.unsupportedCommands) /^(?:username|aaa|radius-server)\s/i.test(t) ? P.identity++ : /^(?:crypto |encr |authentication |group |key |pool |netmask |set |reverse-route\b|match address |ip local pool )/i.test(t) ? P.vpn++ : oe.has(e) && /^(?:telephony-service|max-ephones |max-dn |ip source-address |auto assign |ephone(?:-dn)? |number |device-security-mode |type |button |mac-address )/i.test(t) ? P.telephony++ : /^(?:license udi |no profinet\b)/i.test(t) ? P.platform++ : /^ipv6 ospf /i.test(t) ? P.ospfv3++ : /^(?:mls qos|class-map |match access-group |policy-map |class )/i.test(t) ? P.qos++ : P.other++;
	let se = Object.fromEntries(Object.entries(ae).map(([e, t]) => [e, l.unsupportedCommands.filter((e) => t.test(e.command)).length]));
	return {
		schema: "opl-teaching/1",
		profile: r ? "without-pat" : t === "restore" ? "restore" : t ? "hypothesis" : n ? "cold-arp" : "saved",
		officialRuntime: !1,
		gradeAllowed: !1,
		source: {
			version: /^\d{1,2}(?:\.\d{1,5}){1,3}$/.test(l.sourceVersion) ? l.sourceVersion : "unknown",
			devices: o,
			links: s
		},
		imported: {
			devices: f.devices.size,
			links: re.length,
			active: re.filter((e) => e.isUp).length,
			wireless: l.wireless,
			asaDhcp: p,
			missing: N,
			infrastructureOnly: l.notes.filter((e) => e.includes(": infrastructure only,")).length,
			boundary: ne,
			clientFlags: ie,
			inferredDhcp: [...ee.keys()],
			rejected: se,
			unsupported: l.unsupportedCommands.length,
			coverage: P,
			modelMdix: l.notes.filter((e) => e.includes("Auto-MDIX")).length
		},
		clock: {
			times: x,
			stable: T,
			truncated: C,
			events: y,
			serviceEndMs: Math.floor(f.time)
		},
		routes: w,
		candidates: E,
		ospf: O,
		hsrp: k,
		standbyIssues: A,
		access: d ? gi(e, d, l.physicalPorts, T, u) : void 0,
		channels: j,
		services: M,
		bindings: te
	};
}
// scripts/teaching/faults.ts
var bi = /* @__PURE__ */ Error("fault budget"), xi = 38129;
function Si(e) {
	return e instanceof I || e instanceof L;
}
function Ci(e) {
	return e.isUp && e.media !== "wireless" && e.media !== "console" && e.peer?.device !== e.device && Si(e.peer?.device);
}
function wi(e) {
	let { ip: t, mask: n, gateway: i } = e.active;
	return e.powered && e.nic.isUp && e.nic.media !== "wireless" && !e.ipConflict && (e.ipConfig.mode !== "dhcp" || e.dhcp.state === "bound" && e.dhcp.lease?.ip === t) && r(t) && c(n) && n !== "0.0.0.0" && r(i) && t !== i && f(t, i, n) && ![u(t, n), d(t, n)].some((e) => e === t || e === i);
}
function Ti(e, t, n) {
	let r = /* @__PURE__ */ new Set([e]), i = [{ sw: e }];
	for (let { sw: e, bundle: a } of i) {
		if (e.id === n) return a;
		for (let n of e.ports) {
			let o = n.peer?.device;
			if (!(o instanceof I) || r.has(o) || !Ci(n)) continue;
			let s = e.channels.get(e.portCfg(n).channelGroup ?? -1), c = o.channels.get(o.portCfg(n.peer).channelGroup ?? -1);
			if (s && !s.active.includes(n) || c && !c.active.includes(n.peer) || e.stpStateFor(s ?? n, t) !== "forwarding" || o.stpStateFor(c ?? n.peer, t) !== "forwarding" || !e.portVlans(s ?? n).includes(t) || !o.portVlans(c ?? n.peer).includes(t)) continue;
			let l = s && s.active.length >= 2 ? {
				sw: e,
				uplinks: s.active.slice()
			} : a;
			r.add(o), i.push({
				sw: o,
				bundle: l
			});
		}
	}
}
function Ei(e) {
	let t = /* @__PURE__ */ new Map(), n = [...e.devices.values()].some((e) => e instanceof I && [...e.channels.values()].some((e) => e.active.length >= 2));
	for (let n of e.devices.values()) {
		if (!(n instanceof F) || ![
			"server",
			"pc",
			"laptop",
			"printer"
		].includes(n.kind) || !wi(n)) continue;
		let e = n.nic.peer, r = e?.device;
		if (!e || !(r instanceof I) || r.opMode(e) !== "access") continue;
		let i = r.portCfg(e).accessVlan, a = [
			r.id,
			i,
			n.active.gateway,
			n.active.mask
		].join("|");
		if (!t.has(a)) {
			let e = r.ports.filter((e) => {
				if (!Ci(e) || r.opMode(e) === "routed") return !1;
				let t = e.peer.device;
				return t instanceof L || t instanceof I && (t.layer3 || t.ports.some((t) => t !== e.peer && Ci(t)));
			});
			t.set(a, {
				key: a,
				sw: r,
				hosts: [],
				vlan: i,
				uplinks: e
			});
		}
		t.get(a).hosts.push(n);
	}
	let r = [];
	for (let i of t.values()) if (new Set(i.hosts.map((e) => e.active.ip)).size === i.hosts.length) {
		if (i.uplinks.length >= 2) r.push(i);
		else if (n && i.uplinks.length) {
			let t = Di(e, i.hosts[0].active.gateway), n = t && Ti(i.sw, i.vlan, t.device);
			n && r.push({
				...i,
				...n
			});
		}
	}
	let i = (e) => (e.hosts.some((e) => e.kind === "server") ? 100 : 0) + (e.uplinks.some((t) => e.sw.portCfg(t).channelGroup) ? 20 : 0) + (e.uplinks.some((t) => {
		let n = t.peer?.device;
		return Si(n) && n.standby.rows().some((t) => t.vip === e.hosts[0].active.gateway);
	}) ? 20 : 0) + Math.min(5, e.hosts.length);
	for (let e of r) e.hosts.sort((e, t) => Number(t.kind === "server") - Number(e.kind === "server"));
	return r.sort((e, t) => i(t) - i(e));
}
function Di(e, t) {
	let n = [...e.devices.values()].filter(Si).filter((e) => e instanceof L || e.layer3), r = n.filter((e) => e.stack.activeIfs().some((e) => e.ip === t)), i = () => n.flatMap((e) => e.standby.rows().filter((e) => e.vip === t).map((t) => ({
		...t,
		device: e.id
	}))), a = i();
	if (!a.length && r.length === 1) return { device: r[0].id };
	if (r.length || !a.length) return;
	let o = a[0].group, s = () => {
		let e = i().filter((e) => e.role === "Active");
		return e.length === 1 && e[0].group === o ? e[0].device : "";
	}, c = s();
	if (c && a.every((e) => e.group === o && e.version === a[0].version)) return {
		device: c,
		active: s,
		group: o,
		peers: a.filter((e) => e.role === "Standby" && e.peers).map((e) => e.device)
	};
}
function Oi(e, t, n, r) {
	let { sw: i, uplinks: a, vlan: o } = t, s = t.hosts.slice(0, 5), { gateway: c, mask: l } = s[0].active, u = s.map((e) => e.active.ip), d = Di(e, c);
	if (!d || d.device === i.id) return;
	let f = () => s.every((e, t) => wi(e) && e.active.ip === u[t] && e.active.mask === l && e.active.gateway === c), p = 0;
	function m(e, t, r = 4) {
		let i = 0;
		for (let a = 0; a < r; a++) e.stack.sendEcho(t, {
			ident: xi,
			seq: ++p,
			timeout: 1500,
			ttl: 20
		}, (e) => {
			e.kind === "reply" && e.from === t && i++;
		}), n(1550);
		return i;
	}
	let h = [], g = [];
	function _() {
		for (let e of s) e.stack.clearArp();
		return h.push(s.reduce((e, t) => e + m(t, c), 0)), s.length > 1 && g.push(m(s[1], u[0])), f();
	}
	let v = /* @__PURE__ */ new Map(), y = e.on((e) => {
		if (e.type !== "delivered" || e.tx.status !== "delivered" || e.tx.from !== i.id) return;
		let t = e.tx.frame.payload;
		t.kind === "ipv4" && t.dst === c && t.payload.kind === "icmp" && t.payload.type === "echo-request" && t.payload.ident === xi && v.set(e.tx.linkId, (v.get(e.tx.linkId) ?? 0) + 1);
	}), b = _();
	if (y(), !b || h[0] !== s.length * 4 || g.length && g[0] !== 4 || d.active && d.active() !== d.device) return;
	let x = (e) => v.get(e.link.id) ?? 0, S = a.filter((e) => x(e)).sort((e, t) => x(t) - x(e))[0];
	if (!S) return;
	let C = i.channels.get(i.portCfg(S).channelGroup ?? -1), w = C?.active.includes(S) && C.active.length >= 2 ? C : void 0;
	if (v.size > 1 && (!w || [...v.keys()].some((e) => !w.active.some((t) => t.link?.id === e))) || [...v.values()].reduce((e, t) => e + t, 0) !== h[0]) return;
	let T = !w && d.peers?.length && S.peer.device.id === d.device ? d : void 0, E = T && e.devices.get(T.device), D = a.filter((e) => e !== S), O = w ? D.find((e) => w.active.includes(e) && e.peer.device === S.peer.device) : D.find((e) => d.peers?.includes(e.peer.device.id)) ?? D[0];
	if (!O) return;
	let k = S.link, A = {
		device: i.id,
		port: r(S),
		peer: S.peer.device.id,
		remote: r(S.peer),
		alternate: O.peer.device.id,
		altPort: r(O),
		altRemote: r(O.peer)
	}, j = [], ee = [], M = () => {
		w && j.push(w.active.length), T?.active && ee.push(T.active());
	};
	if (M(), E ? E.setPower(!1) : e.disconnect(k.id), n(9e4), _() && (M(), E ? E.setPower(!0) : e.connect(k.a, k.b, k.cable, k.id), n(9e4), _())) return M(), {
		...A,
		kind: w ? "channel" : T ? "hsrp" : "uplink",
		action: E ? "power" : "link",
		sources: s.map((e) => e.id),
		gateway: d.device,
		vlan: o,
		replies: h,
		...g.length ? { control: g } : {},
		...w ? {
			group: w.group,
			joined: j
		} : {},
		...T ? {
			group: T.group,
			active: ee
		} : {}
	};
}
function ki(e) {
	let t = [], n = (e) => ({
		faults: t,
		faultScope: e
	}), r = performance.now() + 4e3, i = 32e4, a = () => {
		if (performance.now() >= r || i <= 0) throw bi;
	};
	try {
		if (!e || /<!DOCTYPE|<!ENTITY/i.test(e)) return n("unsupported");
		if (e.length > 18874368) return n("limited");
		let r = U(e), o = W(W(r, "PACKETTRACER5") ?? r.children[0], "NETWORK");
		if (!o) return n("unsupported");
		if (G(W(o, "DEVICES"), "DEVICE").length > 160 || G(W(o, "LINKS"), "LINK").length > 224) return n("limited");
		a();
		let { project: s, report: c } = br(e, "Fault copy", { tryAmbiguousDhcp: !1 }), l = (e) => c.physicalPorts?.[e.device.id]?.[e.name] || e.name, u = [], d = !1;
		for (let e = 0; e < 3; e++) {
			a();
			let { net: r } = zn(structuredClone(s));
			Er(r, o);
			let c = (e) => {
				let t = r.time + e;
				for (;;) {
					a();
					let e = Math.min(1500, i), n = r.runUntil(t, e);
					if (i -= n, r.stormWarning) throw bi;
					if (n < e) break;
				}
			};
			c(24e4);
			let f = Ei(r);
			if (!e) {
				let e = /* @__PURE__ */ new Set();
				for (let t of f) {
					let n = new Set(t.uplinks.map((e) => t.sw.portCfg(e).channelGroup)).size === 1 ? t.sw.portCfg(t.uplinks[0]).channelGroup : void 0, r = n ? t.sw.id + "/" + n : t.key;
					e.has(r) || u.push(t.key), e.add(r);
				}
				if (!u.length) return n("none");
				d = u.length > 3 || u.length < f.length || f.some((e) => e.hosts.length > 5);
			}
			let p = f.find((t) => t.key === u[e]), m = p && Oi(r, p, c, l);
			if (m && t.push(m), e + 1 >= u.length) break;
		}
		return n(t.length ? d || t.length < u.length ? "limited" : "sampled" : "baseline");
	} catch (e) {
		return n(e === bi || t.length ? "limited" : "unsupported");
	}
}
// scripts/teaching/pat.ts
function Ai(e) {
	return e.schema === "opl-teaching/1" && e.officialRuntime === !1 && e.gradeAllowed === !1 && e.clock.stable && !e.clock.truncated && !e.imported.rejected.nat && !e.imported.missing.length && e.services && !e.services.limited && e.services.nat.routers === 1 && !e.services.nat.skipped.length;
}
function ji(e, t) {
	if (t.profile !== "saved" || !Ai(t)) return;
	let n = t.services.nat.probes.filter((e) => e.traversed && e.reply && e.translated && e.status === "translated_reply");
	if (!n.length || n.length > 12 || n.some((e) => e.device !== n[0].device)) return;
	let r = n[0].device, i = Date.now() + 2450, a;
	try {
		a = yi(e, !1, !1, {
			device: r,
			deadline: i
		});
	} catch {
		return;
	}
	if (Date.now() >= i || a.profile !== "without-pat" || !Ai(a) || a.source.devices !== t.source.devices || a.source.links !== t.source.links || JSON.stringify(a.routes) !== JSON.stringify(t.routes)) return;
	let o = n.flatMap((e) => {
		let t = a.services.nat.probes.find((t) => t.device === r && t.source === e.source && t.target === e.target && t.protocol === e.protocol && t.from === e.from && t.to === e.to && t.attempt === e.attempt);
		return !t || !t.traversed || t.translated || t.global || t.before || t.after || t.status !== "unverified" && t.status !== "reply_only" || !t.reply && t.protocol === "icmp" && (t.echoes.length !== 5 || !t.echoes.at(-1)?.complete) ? [] : [{
			source: e.source,
			target: e.target,
			protocol: e.protocol,
			reply: t.reply
		}];
	});
	return o.length ? {
		device: r,
		samples: o
	} : void 0;
}
// scripts/teaching/repairExtensions.ts
var Mi = {
	snoop: "新租约与监听绑定",
	helper: "目标服务器租约与网关",
	nat: "本出口转换及回包",
	off: "指定链路实际转发",
	trunk: "指定链路到网关",
	channel: "双端成组及业务转发"
};
function Ni(e) {
	if (!Object.hasOwn(Mi, e.topic)) throw Error("unsupported");
	return [{
		label: Mi[e.topic],
		total: 4
	}];
}
var Pi = (e) => !!e && r(e) && e !== "0.0.0.0";
function Fi(e) {
	return !e.ipConflict && Pi(e.active.ip) && Pi(e.active.gateway) && e.nic.isUp;
}
function Ii(e, t, n, r) {
	e.echo(t, n), e.echo(t, n);
	let i = 0;
	for (let a = 0; a < 4; a++) {
		let a = e.echo(t, n);
		a.reply && r(a) && i++;
	}
	return i;
}
function Li(e, t) {
	let { blocks: n } = e.trial, r = [...e.devices.values()].filter((e) => e instanceof F && e.powered), o = n.flatMap((e) => e.commands), s = e.devices.get(n[0].device);
	if (t.topic === "snoop" || t.topic === "helper") {
		let i = t.topic === "snoop", a = Number(o.find((e) => e.startsWith("ip dhcp snooping vlan "))?.split(" ").at(-1) || t.vlan), c = o.find((e) => e.startsWith("ip helper-address "))?.split(" ").at(-1);
		if (!a || a > 4094 || (i ? !(s instanceof I) : !Pi(c))) throw Error("scope");
		let l = r.find((e) => {
			let t = e.nic.peer;
			return e.ipConfig.mode === "dhcp" && t?.device instanceof I && t.device.portCfg(t).accessVlan === a && (!i || t.device === s && !t.device.portCfg(t).dhcpSnoopingTrust);
		});
		if (!l) throw Error("no-client");
		l.release(), e.advance(1500), l.renew(), e.advance(3e4);
		let u = l.dhcp.lease;
		if (!Fi(l) || l.dhcp.state !== "bound" || !u || u.ip !== l.active.ip || !Pi(u.server) || ![...e.devices.values()].some((e) => (e instanceof L || e instanceof F || e instanceof I) && e.stack.isLocalIp(u.server) && e.dhcpServer?.bindings.get(l.nic.mac)?.ip === u.ip)) return [0];
		if (i) {
			if (!(s instanceof I) || !s.snooping.active.has(a) || !s.snooping.bindings(e.net.time).some((e) => e.ip === u.ip && e.mac === l.nic.mac && e.vlan === a && e.port === l.nic.peer?.name)) return [0];
		} else if (u.server !== c || !n.some((t) => e.devices.get(t.device)?.id && e.devices.get(t.device).stack.isLocalIp(u.relay || ""))) return [0];
		return [Ii(e, l, l.active.gateway, () => !0)];
	}
	if (t.topic === "nat" && s instanceof L) {
		let c = o.filter((e) => e.startsWith("access-list ")).map((e) => e.split(" ").slice(-2)), l = t.ports.find((e) => e.device === n[0].device);
		if (!l || !c.length) throw Error("egress");
		let d = e.port(l.device, l.port).link?.id;
		if (!d) throw Error("outside");
		let f = r.filter((e) => Fi(e) && e.kind === "server" && e.ipConfig.mode !== "dhcp"), p = 4;
		for (let [t, n] of c) {
			let o = r.find((e) => Fi(e) && u(e.active.ip, a(~i(n) >>> 0)) === t);
			if (!o) throw Error("client");
			let c = f.find((t) => t !== o && s.stack.lookup(t.active.ip)?.iface.name === e.port(l.device, l.port).name);
			if (!c) throw Error("server");
			p = Math.min(p, Ii(e, o, c.active.ip, (e) => e.nat && e.links.includes(d) && e.hops.includes(s.id)));
		}
		return [p];
	}
	let c = /* @__PURE__ */ new Set();
	if (t.topic === "channel") {
		if (n.length !== 2) throw Error("pair");
		for (let t of n) {
			let n = e.devices.get(t.device), r = Number(t.commands.find((e) => e.startsWith("channel-group "))?.split(" ")[1]);
			if (!(n instanceof I) || !r) throw Error("channel");
			let i = n.etherChannels().find((e) => e.group === r);
			if (!i?.port.isUp || i.members.length !== 2 || i.members.some((e) => e.state !== "P" || !e.port.link)) return [0];
			i.members.forEach((e) => c.add(e.port.link.id));
		}
		if (c.size !== 2) throw Error("members");
	} else if (t.topic === "trunk" || t.topic === "off") {
		for (let n of t.ports) {
			let t = e.port(n.device, n.port);
			if (!t.link) throw Error("link");
			c.add(t.link.id);
		}
		if (c.size !== 1) throw Error("ambiguous");
	} else throw Error("unsupported");
	let l = r.filter((e) => {
		let n = e.nic.peer;
		return Fi(e) && e.ipConfig.mode !== "dhcp" && (!t.vlan || n?.device instanceof I && n.device.portCfg(n).accessVlan === t.vlan);
	}).sort((t, r) => Number(n.some((t) => e.devices.get(t.device) === r.nic.peer?.device)) - Number(n.some((n) => e.devices.get(n.device) === t.nic.peer?.device))).slice(0, 6);
	if (!l.length) throw Error("sample");
	for (let t of l) {
		let n = Ii(e, t, t.active.gateway, (e) => e.links.some((e) => c.has(e)));
		if (n === 4) return [n];
	}
	return [0];
}
// scripts/teaching/repair.ts
var Ri = /* @__PURE__ */ Error("budget"), zi = /* @__PURE__ */ Error("incomplete"), J = /* @__PURE__ */ Error("cli"), Bi = /* @__PURE__ */ Error("port"), Vi = /* @__PURE__ */ Error("regression");
function Y(e, t = zi) {
	if (!e) throw t;
}
function X(e) {
	return r(e) && a(i(e)) === e && !/^(?:0|127|2(?:2[4-9]|[34]\d|5[0-5]))\./.test(e);
}
function Hi(e, t) {
	return X(e) && c(t) && t !== "0.0.0.0" && e !== u(e, t) && e !== d(e, t);
}
function Ui(e) {
	return /^(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./.test(e);
}
function Z(e) {
	return e instanceof L || e instanceof I;
}
function Wi(e, t) {
	let n = e.devices.get(t);
	return Y(n instanceof F && n.powered && n.nic.isUp), n;
}
function Gi(e, t) {
	let n = e.devices.get(t);
	return Y(Z(n) && n.stack.forwarding && n.powered), n;
}
function Ki(e) {
	return [...e.devices.values()].filter((e) => e instanceof F && e.powered && e.nic.isUp && !e.ipConflict && Hi(e.active.ip, e.active.mask) && (e.ipConfig.mode !== "dhcp" || e.dhcp.state === "bound"));
}
function qi(e, t, n) {
	Y(Z(e) && /^(?:(?:Fast|Gigabit|TenGigabit)?Ethernet|Serial)\d{1,4}(?:\/\d{1,4}){0,2}$/.test(t), Bi);
	let r = n.physicalPorts?.[e.id] ?? {}, i = e.ports.filter((e) => r[e.name] === t), a = e.port(t);
	return Y(i.length === 1 && (!a || a === i[0]) && (a || e.importedPorts.get(t) === i[0].name), Bi), i[0];
}
function Ji(e, t) {
	return e === "exit" ? !0 : t === "mutual" ? /^(?:ip route [\d.]+ [\d.]+|no ip route 0\.0\.0\.0 0\.0\.0\.0) [\d.]+$/.test(e) : e.startsWith("interface ") ? !0 : t === "network" ? /^(?:no (?:shutdown|switchport|ip address)|ip address [\d.]+ 255\.255\.255\.252)$/.test(e) : t === "backup" ? /^(?:vlan \d{1,4}|switchport (?:mode trunk|trunk (?:encapsulation dot1q|allowed vlan (?:add |1,)\d{1,4})))$/.test(e) : /^(?:no shutdown|switchport (?:mode trunk|trunk (?:encapsulation dot1q|(?:allowed vlan add|native vlan) \d{1,4}))|channel-group \d{1,3} mode (?:active|passive|desirable|auto|on)|ip dhcp snooping vlan \d{1,4}|(?:no )?ip helper-address [\d.]+|access-list \d{1,2} permit [\d.]+ [\d.]+|ip nat (?:inside|outside)|ip nat inside source list \d{1,2} interface \S+ overload)$/.test(e);
}
function Yi(e, t, n) {
	let { device: r, commands: i } = t, a = e.devices.get(r), o = e.trial.probe;
	Y(Z(a) && a.powered && Array.isArray(i) && i.length >= 4 && n.lines + i.length <= 96 && i[0] === "enable" && i[1] === "configure terminal" && i.at(-1) === "end", J);
	let s = new Cn(a);
	if (o.kind === "mutual") {
		let t = Gi(e, o.branch), n = a.stack.routingTable().filter((e) => e.code === "S" && e.prefix === 0);
		Y(r === o.router && n.length === 1 && n[0].nextHop && t.stack.isLocalIp(n[0].nextHop) && i.at(-2) === "no ip route 0.0.0.0 0.0.0.0 " + n[0].nextHop && i.slice(2, -2).every((e) => e.startsWith("ip route ")), J);
	}
	o.kind === "backup" && Y(a instanceof I);
	let c;
	try {
		s.open();
		for (let [t, a] of i.entries()) {
			Y(!s.pending && !s.hidden && !s.busy && !s.closed && typeof a == "string" && a.length <= 152 && !/[^a-z0-9,./ -]/i.test(a), J), t >= 2 && t < i.length - 1 && Y(Ji(a, o.kind), J);
			let l = /(?:^| )interface (\S+)(?: overload)?$/.exec(a);
			if (o.kind === "network") {
				if (l) {
					let e = o.pairs.find((e) => e.a === r && l[1] === e.pa || e.b === r && l[1] === e.pb);
					Y(e, Bi), c = e.a === r ? e.ipA : e.ipB;
				}
				a.startsWith("ip address ") && Y(a === "ip address " + c + " 255.255.255.252", J);
			}
			o.kind === "backup" && (l && Y((r !== o.device || l[1] !== o.port) && (r !== o.peer || l[1] !== o.remote) && !l[1].startsWith("Vlan"), Bi), /^(vlan |switchport trunk allowed )/.test(a) && Y(Number(/\d+$/.exec(a)?.[0]) === o.vlan, J)), l && !/^Vlan\d{1,4}$/.test(l[1]) ? e.port(r, l[1]).name !== l[1] && n.mapped++ : Y(!a.startsWith("interface ") || !!l, J), s.buffer = "", s.input(a), Y(!s.closed && !s.busy && !s.pending && !s.hidden && !/^\s*%(?!SYS-5-CONFIG_I)/m.test(s.buffer) && !/invalid input|incomplete command|unknown command|ambiguous command|bad mask/i.test(s.buffer), J), (t === 0 || t === i.length - 1) && Y(s.mode === "priv", J), t === 1 && Y(s.mode === "config", J), n.lines++;
		}
	} finally {
		s.detach();
	}
}
function Xi(e, t) {
	let n = 0;
	return (r, i, a = 20) => {
		Y(X(i) && a >= 1 && a <= 64);
		let o = {
			reply: !1,
			links: [],
			hops: [],
			drops: [],
			nat: !1
		}, s = r.stack.newEchoIdent(), c, l = e.on((t) => {
			if (t.type === "drop") {
				let e = t.drop.frame.payload;
				e.kind === "ipv4" && e.id === c && e.dst === i && o.drops.push({
					device: t.drop.device,
					reason: t.drop.reason
				});
			}
			if (t.type !== "tx" && t.type !== "delivered") return;
			let a = t.tx.frame.payload;
			if (a.kind !== "ipv4" || a.dst !== i || a.payload.kind !== "icmp" || a.payload.type !== "echo-request" || a.payload.seq !== n || (t.type === "tx" && t.tx.from === r.id && a.payload.ident === s && (c = a.id), t.type !== "delivered" || t.tx.status !== "delivered" || a.id !== c)) return;
			o.links.push(t.tx.linkId), o.hops.push(t.tx.from);
			let l = e.devices.get(t.tx.from);
			if (r instanceof F && l instanceof L && a.src !== r.active.ip) {
				let e = a.payload.ident;
				l.natTable.some((t) => t.insideLocal === r.active.ip && t.insideGlobal === a.src && (t.proto === "any" || t.proto === "icmp" && t.insideLocalPort === s && t.insideGlobalPort === e)) && (o.nat = !0);
			}
		});
		try {
			r.stack.sendEcho(i, {
				ident: s,
				seq: ++n,
				timeout: 1400,
				ttl: a
			}, (e) => {
				o.reply = e.kind === "reply" && e.from === i;
			}), t(1450);
		} finally {
			l();
		}
		return o;
	};
}
function Zi(e, t, n, r = 20) {
	for (let i = 0; i < 3; i++) e.echo(t, n, r);
	return Array.from({ length: 4 }, () => e.echo(t, n, r));
}
function Q(e, t, n) {
	return Zi(e, t, n).filter((e) => e.reply).length;
}
function Qi(e, t) {
	let n = Gi(e, t.a), r = Gi(e, t.b), i = e.port(t.a, t.pa), a = e.port(t.b, t.pb), o = "255.255.255.252";
	Y(n !== r && i.peer === a && i.link && a.peer === i, Bi), Y(t.ipA !== t.ipB && Hi(t.ipA, o) && Hi(t.ipB, o) && f(t.ipA, t.ipB, o));
	let s = n.stack.ifByName(i.name), c = r.stack.ifByName(a.name);
	e.changed && Y(s?.ip === t.ipA && s.mask === o && c?.ip === t.ipB && c.mask === o && s.isUp() && c.isUp() && ![...e.devices.values()].some((e) => (Z(e) || e instanceof F) && (e !== n && e.stack.isLocalIp(t.ipA) || e !== r && e.stack.isLocalIp(t.ipB))));
	let l = (t, n) => n && X(n) ? Zi(e, t, n, 1).filter((e) => e.reply && e.links.length === 1 && e.links[0] === i.link.id).length : 0, u = l(n, c?.ip) + l(r, s?.ip);
	return e.changed || Y(u < 8), u;
}
function $i(e, t) {
	let n = Gi(e, t.router), r = Gi(e, t.branch), i = n.ports.find((e) => e.peer?.device === r && e.isUp);
	Y(i && i.peer);
	let a = n.stack.ifByName(i.name)?.ip, o = r.stack.ifByName(i.peer.name)?.ip;
	Y(a && o);
	let s = r.stack.activeIfs().filter((e) => e.ip !== o).map((t) => Ki(e.net).find((e) => e.active.gateway === t.ip && f(e.active.ip, t.ip, t.mask)));
	Y(s.length && s.length <= 8 && s.every((e) => !!e));
	let c = [
		"203.0.113.77",
		"192.0.2.123",
		"198.51.100.199"
	].find((e) => [n, r].every((t) => !t.stack.routingTable().some((t) => t.prefix && u(e, t.mask) === t.network)));
	Y(c && r.stack.lookup(c)?.nextHop === a);
	let l = n.stack.lookup(c);
	e.changed ? Y(l?.nextHop !== o) : Y(l?.nextHop === o && l.route.prefix === 0);
	let d = n.ports.map((e) => e.peer?.device).find((e) => Z(e) && e !== r && !!n.stack.activeIfs().find((t) => t.ip === e.stack.lookup(c)?.nextHop)) ?? n, p = Zi(e, d, c, 12), m = p.filter((e) => e.hops.filter((e) => e === n.id).length >= 2 && e.hops.filter((e) => e === r.id).length >= 2 && e.drops.some((e) => e.reason.includes("TTL expired"))).length;
	e.changed ? Y(p.every((e) => e.reply || !l && (d === n || e.drops.some((e) => e.device === n.id && e.reason.startsWith("No route"))))) : Y(m === p.length);
	let h = 0;
	for (let t of s) {
		let r = n.stack.lookup(t.active.ip);
		Y(r?.nextHop === o && (!e.changed || r.route.prefix > 0)), h += Q(e, n, t.active.ip);
	}
	return {
		loops: m,
		ok: h,
		total: s.length * 4
	};
}
function ea(e, t) {
	let n = Wi(e, t.device);
	Y(n.ipConfig.mode === "static" && Hi(t.ip, t.mask) && Hi(t.gateway, t.mask) && t.ip !== t.gateway && f(t.ip, t.gateway, t.mask));
	let r = [...e.devices.values()].filter((e) => e !== n);
	Y(!r.some((e) => (Z(e) || e instanceof F) && e.stack.isLocalIp(t.ip))), Y(r.some((e) => Z(e) && (e.stack.activeIfs().some((e) => e.ip === t.gateway && e.mask === t.mask) || e.standby.rows().some((e) => e.vip === t.gateway && e.role === "Active")))), n.ipConfig = {
		...n.ipConfig,
		ip: t.ip,
		mask: t.mask,
		gateway: t.gateway
	}, n.applyConfig();
}
function ta(e, t) {
	let n = Wi(e, t.device), r = Ki(e.net).filter((e) => e !== n), i = r.find((e) => f(e.active.ip, t.ip, t.mask)), a = r.filter((e) => !f(e.active.ip, t.ip, t.mask) && X(e.active.gateway) && Ui(e.active.ip) === Ui(t.ip)), o = a.find((e) => e.kind !== "server") ?? a[0], s = a.find((e) => e.kind === "server") ?? a[0];
	Y(o && s && X(n.active.ip) && !n.ipConflict);
	let c = Q(e, n, t.gateway), l = Q(e, n, s.active.ip) + Q(e, o, n.active.ip) + (i ? Q(e, n, i.active.ip) : 0);
	return e.changed && Y(!n.ipConflict && n.active.ip === t.ip && n.active.gateway === t.gateway && n.active.mask === t.mask), {
		gateway: c,
		peers: l,
		total: i ? 12 : 8
	};
}
function na(e, t) {
	let n = e.port(t.device, t.port), r = e.port(t.peer, t.remote), i = n.link;
	Y(i && n.peer === r && n.device instanceof I && t.sources.length && t.sources.length <= 5 && new Set(t.sources).size === t.sources.length);
	let a = t.sources.map((t) => Wi(e, t)), o = a[0].active.gateway;
	Y(Gi(e, t.gateway).stack.activeIfs().some((e) => e.ip === o) && a.every((e) => e.active.gateway === o && e.nic.peer?.device === n.device && n.device instanceof I && n.device.portCfg(e.nic.peer).accessVlan === t.vlan));
	let s = Ki(e.net).filter((e) => e.kind === "pc" && X(e.active.gateway) && e.active.gateway !== o && Ui(e.active.ip) === Ui(o)).slice(0, 2), c = (t) => {
		let n = 0;
		for (let r of a) {
			r.stack.clearArp();
			for (let a = 0; a < 4; a++) {
				let a = e.echo(r, o);
				a.reply && a.links.includes(i.id) === t && n++;
			}
		}
		let r = a.length > 1 ? Q(e, a[1], a[0].active.ip) : 0, c = s.map((t) => Q(e, t, a[0].active.ip));
		return s.length && c.push(Q(e, a[1] ?? a[0], s[0].active.ip)), {
			total: n,
			local: r,
			cross: c
		};
	}, l = c(!0);
	e.net.disconnect(i.id), e.advance(9e4);
	let u = c(!1);
	e.net.connect(i.a, i.b, i.cable, i.id), e.advance(9e4);
	let d = c(!0), f = a.length * 4;
	Y(l.total === f && d.total === f && (a.length === 1 || [
		l,
		u,
		d
	].every((e) => e.local === 4)), Vi), Y(e.changed || u.total < f);
	let p = l.cross.map((e, t) => e === 4 && d.cross[t] === 4 ? t : -1).filter((e) => e >= 0);
	return {
		gateway: u.total,
		total: f,
		cross: p.reduce((e, t) => e + u.cross[t], 0),
		samples: p.length * 4
	};
}
function ra(e) {
	let t = e.trial.probe;
	switch (t.kind) {
		case "mutual": {
			let n = $i(e, t);
			return {
				metrics: [{
					label: "未知目标环路",
					total: 4,
					lower: !0
				}, {
					label: "下游业务应答",
					total: n.total
				}],
				values: [n.loops, n.ok]
			};
		}
		case "host": {
			let n = ta(e, t);
			return {
				metrics: [{
					label: "到网关应答",
					total: 4
				}, {
					label: "终端互通",
					total: n.total
				}],
				values: [n.gateway, n.peers]
			};
		}
		case "network": {
			Y(t.pairs.length > 0 && t.pairs.length <= 6);
			let n = t.pairs.reduce((t, n) => t + Qi(e, n), 0);
			return {
				metrics: [{
					label: "指定直连口双向应答",
					total: t.pairs.length * 8
				}],
				values: [n]
			};
		}
		case "backup": {
			let n = na(e, t), r = [{
				label: "断线后到网关",
				total: n.total
			}], i = [n.gateway];
			return n.samples && (r.push({
				label: "断线后跨网段应答",
				total: n.samples
			}), i.push(n.cross)), {
				metrics: r,
				values: i
			};
		}
		default: return {
			metrics: Ni(t),
			values: Li(e, t)
		};
	}
}
function ia(e, t) {
	let n = Ki(e).filter((e) => e !== t && X(e.active.gateway)), r = n.filter((e) => e.kind !== "server"), i = n.filter((e) => e.services?.http?.enabled), a = [], o = (e) => e.filter((t, n) => e.findIndex((e) => e.active.gateway === t.active.gateway) === n), s = o(r).slice(0, 3), c = o(i);
	for (let e of s) {
		a.push({
			src: e.id,
			dst: "",
			http: !1
		});
		let t = r.find((t) => t.active.gateway !== e.active.gateway);
		t && a.push({
			src: e.id,
			dst: t.id,
			http: !1
		});
		for (let t of /* @__PURE__ */ new Set([c[0], c.at(-1)])) t && t !== e && e.active.gateway !== t.active.gateway && a.push({
			src: e.id,
			dst: t.id,
			http: !1
		}, {
			src: e.id,
			dst: t.id,
			http: !0
		});
	}
	return a;
}
function aa(e, t) {
	let n = [];
	for (let r of t) {
		let t = e.net.devices.get(r.src), i = e.net.devices.get(r.dst);
		Y(t instanceof F);
		let a = i instanceof F ? i.active.ip : t.active.gateway;
		if (!X(a)) n.push(0);
		else if (r.http) {
			let r = !1;
			t.stack.tcpRequest(a, 80, "GET / HTTP/1.0\r\n\r\n", (e) => {
				r = e.ok && /^HTTP\/1\.[01] 200\b/.test(String(e.data));
			}), e.advance(4e3), n.push(+!!r);
		} else {
			let r = e.echo(t, a);
			for (let n = 0; !r.reply && n < 3; n++) r = e.echo(t, a);
			n.push(r.reply ? r.nat ? 2 : 1 : 0);
		}
	}
	return n;
}
function oa(e, t, n) {
	let r = {
		mapped: 0,
		lines: 0
	}, i = [], a = (e, t) => ({
		passed: e,
		reason: t,
		metrics: i,
		...r
	}), o = performance.now() + 1e4, s = 9e5, c = () => Y(s > 0 && performance.now() < o, Ri);
	try {
		Y(e && e.length <= 18874368 && !/<!DOCTYPE|<!ENTITY/i.test(e));
		let { ids: o, probe: l, blocks: u } = t;
		Y(Array.isArray(o) && o.length > 0 && o.length <= 160 && new Set(o).size === o.length && o.every((e) => /^[A-Z]+\d{1,4}$/.test(e)) && Array.isArray(u) && u.length <= 8 && (l.kind === "host" ? u.length === 0 : u.length > 0));
		let d = U(e), f = W(W(d, "PACKETTRACER5") ?? d.children[0], "NETWORK");
		Y(f && G(W(f, "DEVICES"), "DEVICE").length === o.length && G(W(f, "LINKS"), "LINK").length <= 224), c();
		let { project: p, report: m } = n(() => br(e, "Repair copy", { tryAmbiguousDhcp: !1 }));
		Y(!m.skippedLinks.length && !m.skippedDevices.length);
		function h(e) {
			c();
			let { net: n } = zn(structuredClone(p));
			Er(n, f);
			let i = /* @__PURE__ */ new Map();
			o.forEach((e, t) => {
				let r = n.devices.get("pt" + t);
				r && i.set(e, r);
			});
			let a = (e) => {
				let t = n.time + e;
				for (;;) {
					c();
					let e = Math.min(1500, s), r = n.runUntil(t, e);
					if (s -= r, n.stormWarning) throw Ri;
					if (r < e) break;
				}
			}, d = {
				net: n,
				devices: i,
				advance: a,
				changed: e,
				trial: t,
				port: (e, t) => qi(i.get(e), t, m),
				echo: Xi(n, a)
			};
			a(24e4);
			let h = ia(n, l.kind === "host" ? i.get(l.device) : void 0);
			if (e) {
				for (let e of u) Yi(d, e, r);
				l.kind === "host" && ea(d, l);
			}
			a(l.kind === "network" ? 24e4 : 9e4);
			let g = aa(d, h), _ = ra(d);
			return c(), {
				..._,
				protectedFlows: g,
				checks: h
			};
		}
		let g = n(() => h(!1)), _ = n(() => h(!0));
		Y(g.metrics.length > 0 && g.metrics.length === g.values.length && _.values.length === g.values.length && JSON.stringify(g.metrics) === JSON.stringify(_.metrics));
		let v = !0, y = !1;
		g.metrics.forEach((e, t) => {
			let n = g.values[t], r = _.values[t];
			Y(Number.isInteger(e.total) && e.total > 0 && [n, r].every((t) => Number.isInteger(t) && t >= 0 && t <= e.total)), r !== (e.lower ? 0 : e.total) && (v = !1), (e.lower ? n > r : r > n) && (y = !0), i.push({
				...e,
				before: n,
				after: r
			});
		}), Y(JSON.stringify(g.checks) === JSON.stringify(_.checks));
		let b = g.protectedFlows.filter(Boolean).length;
		if (b) {
			let e = l.kind === "service" && l.topic === "nat", t = g.protectedFlows.filter((t, n) => t !== 0 && (_.protectedFlows[n] === t || e && t === 1 && _.protectedFlows[n] === 2)).length;
			if (i.push({
				label: "原有抽测业务",
				total: b,
				before: b,
				after: t
			}), t !== b) throw Vi;
		}
		return y ? v ? a(!0, "仿真副本复测通过，结论仅覆盖所测路径。") : a(!1, "修改后仍有探测未通过，请核对链路两端和回程。") : a(!1, "没有复现故障或修改后没有改善，暂不提供写入命令。");
	} catch (e) {
		return a(!1, e === Ri ? "仿真超出试验范围，暂不提供写入命令。" : e === Bi ? "未能唯一对应原工程的接口和连线。" : e === Vi ? "原有业务或恢复后的路径未通过复测。" : e === J ? "仿真终端未完整接受配置，请核对设备型号和命令。" : "现有工程或仿真条件不足，未能确认修复效果。");
	}
}
// scripts/teaching/designFault.ts
var sa = 240, ca = 4, la = /* @__PURE__ */ Error("limit"), ua = /* @__PURE__ */ Error("link"), da = /* @__PURE__ */ Error("unavailable"), fa = /* @__PURE__ */ Error("unsupported");
function $(e, t = fa) {
	if (!e) throw t;
}
var pa = (e) => typeof e == "string" && /^[A-Z]{1,8}[1-9]\d{0,3}$/.test(e), ma = (e) => typeof e == "string" && /^(?:(?:Fast|Gigabit|TenGigabit)?Ethernet|Serial|Fa|Gi|Te|Se)\d{1,4}(?:\/\d{1,4}){0,2}$/i.test(e), ha = (e) => e.toLowerCase().replace(/^fa(?=\d)/, "fastethernet").replace(/^gi(?=\d)/, "gigabitethernet").replace(/^te(?=\d)/, "tengigabitethernet").replace(/^se(?=\d)/, "serial"), ga = (e) => r(e) && !/^(?:0|127|169\.254)\./.test(e), _a = (e) => e instanceof L || e instanceof I, va = (e) => e.powered && e.nic.isUp && !e.ipConflict && ga(e.active.ip) && (e.ipConfig.mode !== "dhcp" || e.dhcp.state === "bound" && e.dhcp.lease?.ip === e.active.ip);
function ya(e, t, n, r) {
	let i = e.ports.filter((e) => e.link && e.media !== "console");
	if (!t) return $(!n && i.length && i.some((e) => e.isUp), ua), [...new Set(i.map((e) => e.link))];
	let a = (t) => r.physicalPorts?.[e.id]?.[t.name] || t.name, o = i.filter((e) => e.peer?.device === t && (!n || ha(a(e)) === ha(n)));
	return $(o.length === 1 && o[0].isUp && o[0].media !== "wireless", ua), n && $(i.filter((e) => ha(a(e)) === ha(n)).length === 1, ua), [o[0].link];
}
function ba(e) {
	let t = (t) => {
		let n = /* @__PURE__ */ new Set();
		for (let r of e.ports) r.peer && r.media !== "console" && e.cfg.interfaces[r.name]?.nat === t && n.add(r.peer.device);
		for (let t of n) for (let r of t.ports) r.peer && r.media !== "console" && r.peer.device !== e && n.add(r.peer.device);
		return n;
	}, n = t("inside"), r = t("outside");
	return (t) => {
		if (n.size && r.size && n.has(t) !== r.has(t)) return n.has(t) ? "inside" : "outside";
		let i = e.stack.lookup(t.active.ip);
		return i && e.cfg.interfaces[i.iface.name]?.nat;
	};
}
function xa(e, t) {
	let n = [...e.net.devices.values()], r = n.filter((e) => e instanceof L && e.powered && Object.values(e.cfg.interfaces).some((e) => e.nat === "outside") && Object.values(e.cfg.interfaces).some((e) => e.nat === "inside"));
	$(r.length <= 12, la);
	let i = r.map(ba), a = (e) => {
		if (!r.length) return "inside";
		let t = i.map((t) => t(e));
		return t.every((e) => e === "inside") ? "inside" : t.every((e) => e === "outside") ? "outside" : "unknown";
	}, o = n.filter((e) => e instanceof F), s = o.filter((e) => e.kind === "server" && va(e)), c = s.filter((e) => a(e) === "inside"), l = s.filter((e) => a(e) === "outside"), u = c.filter((e) => e.services?.http?.enabled), d = l.filter((e) => e.services?.http?.enabled), f = u[0] ?? c[0], p = d.at(-1) ?? l.at(-1), m = o.filter((e) => e.kind !== "server" && a(e) === "inside"), h = m.length > 50 || o.some((e) => va(e) && a(e) === "unknown"), g = (e) => ({
		host: e,
		ip: e.active.ip,
		gateway: e.active.gateway
	}), _ = m.slice(0, 50).map(g), v = [], y = (e, t, n) => {
		let r = n?.active.ip ?? e.gateway, i = va(e.host) && ga(r) && e.ip !== r;
		v.push({
			client: e,
			kind: t,
			target: n,
			ip: r,
			eligible: i,
			history: []
		});
	}, b = c.filter((e) => e.nic.peer?.device === t), x = b.length && !m.some((e) => e.nic.peer?.device === t) ? b.map(g) : _;
	for (let e of x.slice(0, 50)) y(e, "gateway");
	for (let e of _) f && y(e, "internal", f), p && y(e, "external", p);
	let S = (e) => n.find((t) => _a(t) && (t.stack.isLocalIp(e.gateway) || t.standby.rows().some((t) => t.vip === e.gateway && t.role === "Active")))?.id, C = _.filter((e) => va(e.host)), w = new Map(C.map((e) => [e, S(e)])), T = /* @__PURE__ */ new Set(), E = C.find((e) => w.get(e) === t.id || e.host.nic.peer?.device === t);
	E && T.add(E);
	for (let e of C) if (e.host.nic.media === "wireless") {
		T.add(e);
		break;
	}
	let D = /* @__PURE__ */ new Set();
	for (let e of C) {
		let t = w.get(e);
		t && !D.has(t) && (D.add(t), T.add(e));
	}
	for (let e of C) T.add(e);
	for (let e of [...T].slice(0, 6)) u[0] && y(e, "http", u[0]), d.at(-1) && y(e, "http", d.at(-1));
	return $(v.some((e) => e.eligible), da), {
		rows: v,
		limited: h || x.length > 50,
		hasExit: r.length > 0
	};
}
function Sa(e, t, n, r) {
	let i = /* @__PURE__ */ new Map(), a = /* @__PURE__ */ new Map(), o = [], s = (e, t) => e + "|" + t, c = e.net.on((t) => {
		if (!r || t.type !== "tx" && t.type !== "delivered") return;
		let o = t.tx.frame.payload;
		if (o.kind !== "ipv4" || (n ? !(o.payload.kind === "tcp" && o.payload.dstPort === 80 && o.payload.data?.startsWith("GET ")) : o.payload.kind !== "icmp" || o.payload.type !== "echo-request")) return;
		if (t.type === "tx") {
			let e = i.get(s(t.tx.from, o.dst));
			e && (n || o.payload.kind === "icmp" && o.payload.ident === e.ident) && a.set(o.id, e);
			return;
		}
		if (t.tx.status !== "delivered") return;
		let c = a.get(o.id);
		if (!c || o.dst !== c.row.ip || c.answer) return;
		let l = t.tx.from, u = t.tx.to, d = c.paths.get(l);
		if (!d || c.paths.has(u)) return;
		let f = e.net.devices.get(l), p = o.payload, m = f instanceof L && p.kind === "icmp" && o.src !== c.row.client.ip && f.natTable.some((e) => e.proto === "icmp" && !e.static && e.insideLocal === c.row.client.ip && e.insideGlobal === o.src && e.insideLocalPort === c.ident && e.insideGlobalPort === p.ident && e.outside === o.dst), h = {
			path: [...d.path, u],
			through: d.through || e.cut.has(t.tx.linkId),
			pat: d.pat || m
		};
		c.paths.set(u, h);
		let g = e.net.devices.get(u);
		(c.row.target ? u === c.row.target.id : _a(g) && (g.stack.isLocalIp(o.dst) || g.standby.rows().some((e) => e.vip === o.dst && e.role === "Active"))) && (c.answer = h, c.end = u);
	});
	try {
		for (let r of t) {
			let { client: t, target: a, ip: c } = r, l = t.host;
			if (!r.eligible || !va(l) || l.active.ip !== t.ip || l.active.gateway !== t.gateway || a && (!va(a) || a.active.ip !== c)) continue;
			let u = {
				row: r,
				paths: /* @__PURE__ */ new Map([[l.id, {
					path: [l.id],
					through: !1,
					pat: !1
				}]])
			};
			o.push(u), i.set(s(l.id, c), u), n ? l.stack.tcpRequest(c, 80, "GET / HTTP/1.0\r\n\r\n", (e) => {
				u.ok = e.ok && /^HTTP\/1\.[01] 200\b/.test(String(e.data));
			}, 3300) : (u.ident = l.stack.newEchoIdent(), l.stack.sendEcho(c, {
				ident: u.ident,
				seq: ++e.serial,
				ttl: 20,
				timeout: 1400
			}, (e) => {
				u.ok = e.kind === "reply" && e.from === c;
			})), e.advance(12);
		}
		e.advance(n ? 3350 : 1450);
	} finally {
		c();
	}
	if (r) for (let e of o) {
		if (!e.ok || !e.answer) continue;
		let t = e.row.history.at(-1);
		t.ok++, e.answer.pat && t.pat++, e.answer.through && t.through++, (!t.path.length || e.answer.through) && (t.path = e.answer.path, t.end = e.end);
	}
}
function Ca(e, t) {
	for (let t of e.net.devices.values()) t instanceof F && t.stack.clearArp();
	for (let e of t) e.history.push({
		ok: 0,
		pat: 0,
		through: 0,
		path: []
	});
	let n = t.filter((e) => e.kind !== "http"), r = t.filter((e) => e.kind === "http");
	for (let t = 0; t < 7; t++) Sa(e, n, !1, t >= 3);
	if (r.length) for (let t = 0; t < 3; t++) Sa(e, r, !0, !0);
}
function wa(e, t) {
	let n = /* @__PURE__ */ new Map();
	function r(e, t) {
		n.has(e) || n.set(e, /* @__PURE__ */ new Set()), n.get(e).add(t);
	}
	for (let t of e.links.values()) {
		if (t.cable === "console") continue;
		let e = t.a.device.id, n = t.b.device.id;
		r(e, n), r(n, e);
	}
	let i = /* @__PURE__ */ new Map();
	for (let e of t) {
		let t = e.history[0].end;
		if (t) {
			if (!i.has(t)) {
				let e = /* @__PURE__ */ new Set([t]);
				for (let t of e) for (let r of n.get(t) ?? []) e.add(r);
				i.set(t, e);
			}
			e.alternate = i.get(t).has(e.client.host.id);
		}
	}
}
function Ta(e, t, n) {
	let r = (e, n) => (t === "pat" ? e.history[n].pat : e.history[n].ok) === (t === "http" ? 3 : ca), i = n.filter((e) => r(e, 0)), a = i.filter((e) => !r(e, 1)), o = a.find((e) => e.alternate && e.history[0].through) || a.find((e) => e.history[0].through) || a[0] || i.find((e) => e.history[0].through) || i[0], s = new Set(i.map((e) => e.history[0].end)).size === 1 && i[0].history[0].end, c = (t) => [...new Set(t.map((t) => e.names.get(t.client.host.id)))].slice(0, 50), l = o?.history[0].path ?? [];
	return {
		kind: t,
		...s ? { target: e.names.get(s) } : {},
		total: i.length,
		down: i.filter((e) => r(e, 1)).length,
		restored: i.filter((e) => r(e, 2)).length,
		excluded: n.length - i.length,
		lost: c(a),
		extra: c(a.filter((e) => e.alternate)),
		path: l.length <= 20 ? l.map((t) => e.names.get(t)) : []
	};
}
function Ea(e, t) {
	let n = [];
	for (let r of [
		"gateway",
		"internal",
		"external",
		"http",
		"pat"
	]) {
		let i = t.filter((e) => e.kind === (r === "pat" ? "external" : r));
		if (!i.length) continue;
		let a = Ta(e, r, i);
		(r !== "pat" || a.total) && n.push(a);
	}
	return n;
}
function Da(e, t) {
	let n = {
		device: pa(t?.device) ? t.device : "",
		...pa(t?.peer) ? { peer: t.peer } : {},
		...ma(t?.port) ? { port: t.port } : {},
		state: "unsupported",
		reason: "工程或设备不支持本次隔离试验。",
		removed: 0,
		wait: 0,
		metrics: []
	}, r = performance.now() + 2e4, i = 1e6, a = () => $(performance.now() < r && i > 0, la);
	try {
		$(typeof e == "string" && e.length && e.length <= 18874368 && !/<!DOCTYPE|<!ENTITY/i.test(e)), $(t && Array.isArray(t.ids) && t.ids.length && t.ids.length <= 160 && t.ids.every(pa) && new Set(t.ids).size === t.ids.length && t.ids.includes(n.device) && (t.peer === void 0 || n.peer && n.peer !== n.device && t.ids.includes(n.peer)) && (t.port === void 0 || n.port && n.peer));
		let r = U(e), o = W(W(r, "PACKETTRACER5") ?? r.children[0], "NETWORK");
		$(o && G(W(o, "DEVICES"), "DEVICE").length === t.ids.length && G(W(o, "LINKS"), "LINK").length <= 224), a();
		let { project: s, report: c } = br(e, "Fault copy", { tryAmbiguousDhcp: !1 });
		$(!c.skippedLinks.length && !c.skippedDevices.length);
		let { net: l } = zn(s);
		Er(l, o);
		let u = new Map(t.ids.map((e, t) => ["pt" + t, e]));
		$(l.devices.size === t.ids.length && [...l.devices.keys()].every((e) => u.has(e)));
		let d = l.devices.get("pt" + t.ids.indexOf(t.device)), f = t.peer ? l.devices.get("pt" + t.ids.indexOf(t.peer)) : void 0;
		$(_a(d) && d.powered && (!t.peer || _a(f)));
		let p = (e) => {
			let t = l.time + e;
			for (;;) {
				a();
				let e = Math.min(1500, i), n = l.runUntil(t, e);
				if (i -= n, l.stormWarning) throw la;
				if (n < e) break;
			}
		};
		p(sa * 1e3);
		let m = ya(d, f, t.port, c), h = {
			net: l,
			advance: p,
			names: u,
			cut: new Set(m.map((e) => e.id)),
			serial: 0
		}, { rows: g, limited: _, hasExit: v } = xa(h, d);
		Ca(h, g), $(g.some((e) => e.history[0].ok === (e.kind === "http" ? 3 : ca)), da);
		for (let e of m) l.disconnect(e.id);
		n.removed = m.length, p(sa * 1e3), n.wait = sa, $(m.every((e) => !e.a.link && !e.b.link), ua), wa(l, g), Ca(h, g);
		for (let e of m) l.connect(e.a, e.b, e.cable, e.id);
		p(sa * 1e3), $(m.every((e) => e.a.link?.id === e.id && e.b.link?.id === e.id), ua), Ca(h, g), a();
		let y = Ea(h, g), b = y.every((e) => e.restored === e.total), x = g.some((e) => e.history[0].through && e.history[0].ok === (e.kind === "http" ? 3 : ca)), S = x && b && !_ && !y.some((e) => !e.total) && (!v || y.some((e) => e.kind === "external"));
		return {
			...n,
			metrics: y,
			state: S ? "tested" : "partial",
			reason: b ? x ? S ? "已复接并复测，仅覆盖有基线应答的样本。" : "已复测可用样本，部分业务缺少可比基线或超出抽样范围。" : "未观测到基线请求经过隔离点，尚不能证明备用路径有效。" : "部分基线业务在复接后仍未恢复，请单独复查。"
		};
	} catch (e) {
		return {
			...n,
			reason: e === la ? "试验超出时间或事件预算，未形成完整对照。" : e === ua ? "未能唯一确认连线或端口已断开。" : e === da ? "未取得稳定的基线应答，无法推断故障影响。" : n.reason
		};
	}
}
// scripts/teaching/browser.ts
function Oa(e, t = "saved") {
	if (t !== "saved" && t !== "restore") throw Error("profile");
	return Na(() => yi(e, t === "restore" && "restore"));
}
function ka(e) {
	return Na(() => ki(e));
}
function Aa(e, t) {
	return Na(() => ji(e, t));
}
function ja(e, t) {
	return oa(e, t, Na);
}
function Ma(e, t) {
	return Na(() => Da(e, t));
}
function Na(e) {
	let t = Math.random, n = O(), r = 17;
	Math.random = () => (r = 1664525 * r + 0x3c6ef35f >>> 0) / 4294967296, k({
		uid: 1,
		ipId: 1
	});
	try {
		return x({
			counter: 1,
			used: /* @__PURE__ */ new Set()
		}, e);
	} finally {
		k(n), Math.random = t;
	}
}
export { Ma as runDesignFault, ka as runTeachingFaults, Oa as runTeachingLab, Aa as runTeachingPat, ja as runTeachingRepair };
