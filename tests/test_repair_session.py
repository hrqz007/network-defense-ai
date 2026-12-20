"""Exercise the repair queue with controlled worker replies and a manual clock."""

import shutil
import subprocess
from pathlib import Path

import pytest


def run(script):
    frontend = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (frontend / "node_modules/esbuild").is_dir():
        pytest.skip("requires Node and installed frontend dependencies")
    setup = r"""
const assert = require("node:assert/strict");
const mod = {exports:{}};
new Function("module", require("esbuild").buildSync({
  entryPoints:["src/repairSession.ts"], platform:"node", format:"cjs",
  define:{"import.meta.url":JSON.stringify("file:///src/repairSession.ts")},
  bundle:true,write:false,
}).outputFiles[0].text)(mod);
const {confirmed,bindTrialFile,repairJob,resetTrials} = mod.exports;
const tick = () => new Promise(resolve => setImmediate(resolve));
const workers=[], timers=new Map();
let seq=0;
global.window = {
  setTimeout(fn){timers.set(++seq,fn);return seq},
  clearTimeout(id){timers.delete(id)}
};
global.Worker = class {
  postMessage({file,trial}){
    this.file=file;
    this.trial=structuredClone(trial);
    workers.push(this);
  }
  terminate(){this.stopped=true}
  reply(data){this.onmessage({data})}
};
const packet=()=>({devices:["SW1","SW2"].map(id=>({id,kind:"交换机"}))});
const file=()=>({name:"same.pkt",size:42});
const plan={devices:["SW1","SW2"],context:{topic:"trunk",vlan:20,
 ports:["SW1","SW2"].map(device=>({device,port:"FastEthernet0/1"}))}};
const choice=device=>({label:device,condition:"本地工程",blocks:[{device,
 commands:["enable","configure terminal","interface FastEthernet0/1",
           "switchport trunk allowed vlan add 20","end"]}]});
const opts=[choice("SW1")];
const good={label:"gateway",before:0,after:4,total:4};
const control={label:"control",before:4,after:4,total:4};
const pass={passed:true,reason:"OK",metrics:[good,control]};
const fail={passed:false,reason:"not restored",metrics:[]};
const blocked=job=>{
  assert.equal(job.status.state,"blocked");
  assert.equal(job.status.result.passed,false);
  assert.equal(job.status.choice,undefined);
};
const launch=job=>{job.subscribe(()=>{});job.start()};
(async()=>{
"""
    cleanup = r"""
await tick();
assert.equal(timers.size,0);
assert.ok(workers.every(w=>w.stopped));
})().catch(e=>{console.error(e);process.exitCode=1});
"""
    subprocess.run(
        ["node", "-"],
        cwd=frontend,
        input=setup + script + cleanup,
        encoding="utf-8",
        check=True,
        timeout=25,
    )


def test_confirmed_requires_real_improvement_and_all_controls_to_pass():
    run(r"""
const measured=metrics=>confirmed({...pass,metrics});
assert.ok(confirmed(pass));
const errors={label:"errors",before:3,after:0,total:3,lower:true};
assert.ok(measured([errors,control]));
for(const result of [null,{}, {...pass,passed:false}, {...pass,passed:"true"}])
  assert.equal(confirmed(result),false);
for(const metrics of [undefined,{},[],[control],[null],[good,,control],
    [good,{...control,after:3}], [good,{...errors,after:1}],
    [{...errors,before:0}], [{...errors,lower:"false"}]])
  assert.equal(measured(metrics),false);
for(const patch of [{label:""}, {label:" "}, {before:-1}, {before:0.5},
    {before:5}, {before:"0"}, {after:5}, {after:NaN}, {total:0}, {total:Infinity},
    {total:2**53,after:2**53}])
  assert.equal(measured([good,{...good,...patch}]),false,JSON.stringify(patch));
""")


def test_cache_is_per_packet_and_file_even_for_identical_names_and_devices():
    run(r"""
const a=packet(), b=packet(), one=file(), two=file();
assert.equal(repairJob(a,plan,opts),undefined);
bindTrialFile(a,one);bindTrialFile(b,two);
const first=repairJob(a,plan,opts), second=repairJob(b,plan,opts);
assert.notEqual(first,second);
assert.equal(repairJob(a,structuredClone(plan),structuredClone(opts)),first);
launch(first);launch(first);launch(second);
await tick();
assert.equal(workers.length,1);
assert.equal(workers[0].file,one);
workers[0].reply(pass);await tick();
assert.equal(first.status.state,"passed");
assert.equal(second.status.state,"running");
assert.equal(workers[1].file,two);
workers[1].reply(fail);await tick();
blocked(second);
assert.equal(repairJob(a,plan,opts),first);
assert.equal(repairJob(b,plan,opts),second);
launch(first);await tick();
assert.equal(workers.length,2);
bindTrialFile(a,two);
const rebound=repairJob(a,plan,opts);
assert.notEqual(rebound,first);
assert.equal(rebound.status.state,"running");
assert.deepEqual(a,packet());
""")


def test_fallback_uses_a_fresh_worker_and_only_discloses_the_verified_choice():
    run(r"""
const p=packet(), f=file();
bindTrialFile(p,f);
const alternatives=[...opts,choice("SW2"),choice("SW1")];
const job=repairJob(p,plan,alternatives);
let notifications=0;
job.subscribe(()=>notifications++);
job.start();await tick();
assert.deepEqual(workers[0].trial.blocks,opts[0].blocks);
assert.deepEqual(workers[0].trial.ids,["SW1","SW2"]);
assert.equal(workers[0].trial.probe.vlan,20);
workers[0].reply({...pass,metrics:[good,{...control,after:2}]});await tick();
assert.equal(job.status.state,"running");
assert.equal(job.status.choice,undefined);
assert.equal(notifications,0);
assert.ok(workers[0].stopped);
assert.equal(workers[1].file,f);
assert.deepEqual(workers[1].trial.blocks,alternatives[1].blocks);
workers[1].reply(pass);await tick();
assert.equal(workers.length,2);
assert.equal(job.status.state,"passed");
assert.deepEqual(job.status.choice,alternatives[1]);
assert.equal(notifications,1);
""")


def test_reject_invalid_batches_and_bind_published_commands_to_verified_snapshot():
    run(r"""
const p=packet();bindTrialFile(p,file());
assert.equal(repairJob(p,plan,[]),undefined);
assert.equal(repairJob(p,plan,[...opts,choice("SW99")]),undefined);
const original=structuredClone(opts);
const job=repairJob(p,plan,opts);
launch(job);
opts[0].blocks[0].commands[3]="invalid";
plan.context.ports[0].port="FastEthernet0/9";
await tick();
assert.deepEqual(workers[0].trial.blocks,original[0].blocks);
assert.equal(workers[0].trial.probe.ports[0].port,"FastEthernet0/1");
opts[0]=choice("SW2");
workers[0].reply(pass);await tick();
assert.equal(job.status.state,"passed");
assert.deepEqual(job.status.choice,original[0]);
""")


def test_reset_interrupts_active_work_drops_pending_jobs_and_allows_new_runs():
    run(r"""
const p=packet(), q=packet();
bindTrialFile(p,file());bindTrialFile(q,file());
const job=repairJob(p,plan,[...opts,choice("SW2")]);
const pending=repairJob(q,plan,opts);
launch(job);launch(pending);await tick();
assert.equal(workers.length,1);
resetTrials();
assert.ok(workers[0].stopped);
assert.equal(repairJob(p,plan,opts),undefined);
assert.equal(repairJob(q,plan,opts),undefined);
bindTrialFile(p,file());
const fresh=repairJob(p,plan,opts);
launch(fresh);await tick();
blocked(job);blocked(pending);
assert.equal(workers.length,2);
workers[1].reply(pass);await tick();
assert.equal(fresh.status.state,"passed");
""")


def test_old_file_reply_after_rebinding_cannot_publish_a_stale_success():
    run(r"""
const p=packet(), replacement=file();
bindTrialFile(p,file());
const old=repairJob(p,plan,opts);
launch(old);await tick();
bindTrialFile(p,replacement);
const current=repairJob(p,plan,opts);
launch(current);
if(!workers[0].stopped)workers[0].reply(pass);
await tick();
blocked(old);
assert.equal(workers[1].file,replacement);
assert.equal(current.status.state,"running");
workers[1].reply(fail);await tick();
blocked(current);
""")


def test_distinct_gui_host_edits_do_not_share_the_empty_command_list_cache():
    run(r"""
const p=packet();p.devices.push({id:"PC1",kind:"终端"});
bindTrialFile(p,file());
const host=ip=>[{label:"static",condition:"PC",blocks:[],probe:{
  kind:"host",device:"PC1",ip,mask:"255.255.255.0",gateway:"10.2.1.254"
}}];
const a=host("10.2.1.2"), b=host("10.2.1.3");
const first=repairJob(p,plan,a), second=repairJob(p,plan,b);
assert.notEqual(first,second);
launch(first);launch(second);
await tick();
assert.deepEqual(workers[0].trial.probe,a[0].probe);
workers[0].reply(pass);await tick();
assert.deepEqual(first.status.choice,a[0]);
assert.deepEqual(workers[1].trial.probe,b[0].probe);
workers[1].reply(fail);await tick();
blocked(second);
""")


def test_detached_job_can_restart_and_timeout_or_error_never_unlocks_commands():
    run(r"""
const p=packet();bindTrialFile(p,file());
const job=repairJob(p,plan,[...opts,choice("SW2")]);
const unsubscribe=job.subscribe(()=>assert.fail("listener was removed"));
job.start();unsubscribe();await tick();
assert.equal(workers.length,0);
launch(job);await tick();
assert.equal(timers.size,1);
timers.values().next().value();await tick();
assert.ok(workers[0].stopped);
assert.equal(workers.length,2);
workers[1].onerror();await tick();
blocked(job);
""")
