/*
 * NetworkDefenseAI optional Packet Tracer Script Module, ES3/Qt Script.
 * Copyright (c) 2026 包头师范学院-人工智能科研虚拟教研室、计算机网络课程教学团队
 * SPDX-License-Identifier: LicenseRef-MITNC-1.0
 * See the repository LICENSE. No network, file, clipboard, credential, or configuration operations.
 * Explicit calls only. See README.md for the optional nda-pt-1 transfer format.
 */
var ndaSession = null;

function main() {
    ndaSession = {watch: [], job: null, batch: null};
    dprint("Ready. Use ndaRead(deviceName, kind) or ndaBatch(list). Kinds: route, nat, hsrp.");
}

function cleanUp() {
    ndaSession = null;
}

function ndaCancel() {
    if (ndaSession) {
        ndaSession.job = null;
        ndaSession.batch = null;
    }
}

function ndaStop(reason) {
    var prefix = ndaSession && ndaSession.batch ?
        "Batch stopped at item " + (ndaSession.batch.items.length + 1) + ". " : "";
    ndaCancel();
    dprint(prefix + reason);
}

function ndaCommand(kind) {
    if (kind === "route") return "show ip route";
    if (kind === "nat") return "show ip nat translations";
    if (kind === "hsrp") return "show standby brief";
    return "";
}

function ndaName(value) {
    return String(value || "").toLowerCase().replace(/^\s+|\s+$/g, "").replace(/\s+/g, " ");
}

function ndaDevice(name) {
    return typeof name === "string" && name.length <= 128 &&
        /\S/.test(name) && !/[\x00-\x1f\x7f\u2028\u2029]/.test(name);
}

function ndaReady() {
    if (!ndaSession) dprint("Start the module first.");
    else if (ndaSession.job || ndaSession.batch) dprint("Busy. Wait or use ndaCancel().");
    else return true;
    return false;
}

function ndaRead(deviceName, kind) {
    if (!ndaReady()) return;
    if (!ndaDevice(deviceName) || !ndaCommand(kind)) return dprint("Check the device name and kind.");
    ndaStart({device: deviceName, kind: kind});
}

function ndaBatch(list) {
    if (!ndaReady()) return;
    if (Object.prototype.toString.call(list) !== "[object Array]" ||
        list.length < 1 || list.length > 36) return dprint("Provide 1 to 36 requests.");
    var plan = [], i, j, entry, prev, name, id, kind;
    // Copy all input before querying any device. Never interpolate it into CLI commands.
    for (i = 0; i < list.length; i++) {
        entry = list[i];
        name = entry && entry.device;
        id = entry && entry.id;
        kind = entry && entry.kind;
        if (!ndaDevice(name) || typeof id !== "string" ||
            !/^(SW|R|FW|AP|PC|SRV|DEV|WAN)[1-9]\d{0,2}$/.test(id) || !ndaCommand(kind))
            return dprint("Check device, id and kind at item " + (i + 1) + ".");
        for (j = 0; j < i; j++) {
            prev = plan[j];
            if ((prev.device === name) !== (prev.id === id) ||
                (prev.id === id && prev.kind === kind))
                return dprint("Duplicate or ambiguous mapping at item " + (i + 1) + ".");
        }
        plan.push({device: name, id: id, kind: kind});
    }
    ndaSession.batch = {plan: plan, items: []};
    ndaStart(plan[0]);
}

// Emit one line even on older Qt Script engines without a global JSON object.
// Only controlled ids/kinds and text with pre-screened control characters enter here.
function ndaExport(items) {
    var rows = [], i, row, escaped;
    for (i = 0; i < items.length; i++) {
        row = items[i];
        escaped = row.text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
            .replace(/\n/g, "\\n").replace(/\t/g, "\\t");
        rows.push('{"device":"' + row.device + '","kind":"' + row.kind + '","text":"' + escaped + '"}');
    }
    var packet = '{"format":"nda-pt-1","items":[' + rows.join(",") + "]}";
    if (packet.length > 2500000) return dprint("Batch too large. Use smaller batches.");
    dprint(packet);
}

function ndaHasLabel(body, value) {
    var from = 0, index;
    if (!value) return false;
    while ((index = body.indexOf(value, from)) >= 0) {
        from = index + value.length;
        if (!/[A-Za-z0-9_]/.test(body.charAt(index - 1)) &&
            !/[A-Za-z0-9_]/.test(body.charAt(from))) return true;
    }
    return false;
}

// Strip only the actual echo and prompt. An unknown table or a partial page aborts
// the batch. The browser performs detailed row validation and address aliasing.
function ndaTable(job) {
    var kind = job.entry.kind, prompt = job.prompt, lines = job.text.split(/[\r\n]+/);
    var body = [], header = false, observedEnd = false, data = false, i, line;
    for (i = 0; i < lines.length; i++) {
        line = lines[i].replace(/^\s+|\s+$/g, "");
        if (!line) continue;
        if (observedEnd) return "";
        if (!body.length) {
            if (line.indexOf(prompt) === 0) line = line.slice(prompt.length);
            if (!line || ndaName(line) === job.command) continue;
        } else if (line === prompt) {
            observedEnd = true;
            continue;
        }
        // Reject any other prompt, syslog, command echo or unexpected text.
        if (/[#>]/.test(line) || /^\s*%[A-Z]+-\d-/i.test(line)) return "";
        if (kind === "route") {
            if (/^(Codes:\s*|Gateway of last resort\b|路由表)/i.test(line)) header = true;
            else if (/^[CLRSODBi]\*?(\s*(IA|N1|N2|E1|E2|EX|L1|L2))?\s+[\d.]+\s*(\/\d+)?\s+/i.test(line))
                data = true;
            else if (!/^([A-Za-z*+%]\w?(\s+\w+)?\s+-\s+|[\d.]+\/\d+\s+is\s+(variably\s+)?subnetted|\[\d+\/\d+\]\s+via\b)/i.test(line)) return "";
        } else if (kind === "nat") {
            if (/^(Pro(to)?\s+)?Inside global\s+Inside local\s+Outside local\s+Outside global$/i.test(line)) header = true;
            else if (/^(tcp|udp|icmp|---)\s+[\d.]+/i.test(line)) data = true;
            else return "";
        } else {
            if (/^Interface\s+Grp\s+Pri\s+P?\s*State\s+Active\s+Standby\s+Virtual IP$/i.test(line)) header = true;
            else if (/^\S+\s+\d+\s+\d+\s*P?\s+(Active|Standby|Init|Learn|Listen|Speak)\s+/i.test(line)) data = true;
            else if (!/^(\||P\s+indicates\s+(configured\s+to\s+)?preempt)/i.test(line)) return "";
        }
        body.push(line);
    }
    // Never turn a silent result into evidence of an empty table.
    if (!header || (!data && !observedEnd)) return "";
    var alias = job.entry.id + "#", table = body.join("\n");
    if (ndaHasLabel(table, prompt.slice(0, -1))) return "";
    for (i = 0; i < ndaSession.batch.plan.length; i++) {
        if (ndaHasLabel(table, ndaSession.batch.plan[i].device)) return "";
    }
    return alias + job.command + "\n" + table + "\n" + alias;
}

function ndaFinish(session, args) {
    var job = session.job, batch = session.batch, text;
    if (!job.started || ndaName(args.inputCommand) !== job.command ||
        !(args.status === 0 || args.status === "eStatusOk") ||
        !/\S/.test(job.text) || /invalid input|incomplete command|ambiguous command|unknown command/i.test(job.text))
        return ndaStop("No complete supported result. Inspect the device CLI.");
    if (!batch) {
        ndaCancel();
        return dprint(">>> " + job.command + "\n" + job.text + "\n<<<");
    }
    text = ndaTable(job);
    if (!text) return ndaStop("Missing or unsupported table. Copy manually.");
    batch.items.push({device: job.entry.id, kind: job.entry.kind, text: text});
    session.job = null;
    if (batch.items.length < batch.plan.length) return ndaStart(batch.plan[batch.items.length]);
    session.batch = null;
    ndaExport(batch.items);
}

function ndaWatch(session, term, name) {
    var watch = {name: name};
    function active() {
        return ndaSession === session && session.job && session.job.watch === watch;
    }
    term.registerEvent("commandStarted", null, function(src, args) {
        if (!active()) return;
        if (session.job.started || ndaName(args.inputCommand) !== session.job.command)
            return ndaStop("Unexpected terminal input. Copy manually.");
        session.job.started = true;
    });
    term.registerEvent("moreDisplayed", null, function() {
        if (active()) ndaStop("Paged output. Copy manually.");
    });
    term.registerEvent("outputWritten", null, function(src, args) {
        if (!active() || !session.job.started || args.isDebug) return;
        if (typeof args.newOutput !== "string" || args.cursorPositionFromEnd > 0)
            return ndaStop("Edited output. Copy manually.");
        var job = session.job;
        job.text += args.newOutput;
        if (job.text.length > 65536 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u2028\u2029]/.test(args.newOutput) ||
            /--\s*(More|更多)\s*--|password\s*:|username\s*:|口令\s*[:：]|密码\s*[:：]|\.\.\.|…/i.test(job.text))
            ndaStop("Paged, protected or unsupported output. Copy manually.");
    });
    term.registerEvent("commandEnded", null, function(src, args) {
        if (active()) ndaFinish(session, args);
    });
    session.watch.push(watch);
    return watch;
}

function ndaStart(entry) {
    var session = ndaSession, watch = null, i;
    if (!session || session.job || !entry || !ndaDevice(entry.device) || !ndaCommand(entry.kind)) return;
    try {
        var device = ipc.network().getDevice(entry.device);
        if (!device) return ndaStop("Device not found.");
        var term = device.getCommandLine();
        var prompt = term && String(term.getPrompt());
        if (!term || !/^[A-Za-z0-9_.:\/-]+#$/.test(prompt) || String(term.getCommandInput()) !== "")
            return ndaStop("An idle privileged EXEC prompt is required. The module never logs in.");
        for (i = 0; i < session.watch.length; i++) {
            if (session.watch[i].name === entry.device) watch = session.watch[i];
        }
        if (!watch) watch = ndaWatch(session, term, entry.device);
        session.job = {watch: watch, entry: entry, prompt: prompt,
            command: ndaCommand(entry.kind), started: false, text: ""};
        term.enterCommand(session.job.command);
    } catch (error) {
        ndaStop("Unable to read this terminal. Check module permissions or copy manually.");
    }
}
