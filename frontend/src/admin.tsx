import React, { useEffect, useState } from "react";
import {
  useApp,
  api,
  Field,
  Heading,
  Btn,
  Empty,
  Modal,
  fmt,
  labels,
  Pill,
} from "./core";
export default function Admin() {
  const { h, run } = useApp();
  const [page, set] = useState(0),
    [a, show] = useState<any>(),
    [settings, edit] = useState<any>(),
    [account, user] = useState<any>(),
    [raw, detail] = useState<any>();
  async function reload() {
    const r = await api("admin");
    show(r);
    edit(r.settings);
  }
  useEffect(() => {
    run(reload);
  }, []);
  if (!a) return <Empty>读取管理信息…</Empty>;
  const save = () =>
    run(async () => {
      if (account.id)
        await api(
          "admin/users/" + account.id,
          { enabled: account.enabled, password: account.password },
          "PUT",
        );
      else await api("admin/users", account);
      user(null);
      await reload();
    }, "已保存用户");
  return (
    <>
      <Heading
        title="系统管理"
        sub={
          "服务队列　处理中 " +
          a.queue.running +
          "　等待 " +
          a.queue.waiting +
          "　并行峰值 " +
          a.queue.peak
        }
      >
        <Btn onClick={() => run(reload)}>刷新</Btn>
      </Heading>
      <div className="tabs adminTabs" role="group" aria-label="管理栏目">
        {["用户管理", "模型与限额", "操作日志", "模型日志", "备份恢复"].map(
          (v, i) => (
            <button
              key={v}
              aria-pressed={page === i}
              className={page === i ? "active" : ""}
              onClick={() => set(i)}
            >
              {v}
            </button>
          ),
        )}
      </div>
      <section className="panel adminPane">
        {page === 0 && (
          <>
            <div className="sectionHead">
              <h2>账号列表</h2>
              <Btn
                kind="primary"
                onClick={() =>
                  user({ name: "", login: "", role: "teacher", password: "" })
                }
              >
                创建用户
              </Btn>
            </div>
            <div className="scroll accountTable">
              <table>
                <thead>
                  <tr>
                    <th>账号</th>
                    <th>姓名</th>
                    <th>角色</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {a.users.map((v) => (
                    <tr key={v.id}>
                      <td>{v.login}</td>
                      <td>{v.name}</td>
                      <td>{labels[v.role]}</td>
                      <td>{v.enabled ? "正常" : "停用"}</td>
                      <td>
                        <Btn
                          aria-label={"管理 " + v.name + "（" + v.login + "）"}
                          disabled={v.id === h.user.id}
                          onClick={() => user({ ...v, password: "" })}
                        >
                          管理
                        </Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {page === 1 && (
          <>
            <h2>外部模型服务</h2>
            <p>
              {h.demo
                ? "演示库固定使用独立模拟服务，外部请求关闭。"
                : "使用允许列表中的 HTTPS 接口，填写兼容接口前缀，不含 /chat/completions。"}
            </p>
            <div className="row">
              {["enabled", "images"].map((k, i) => (
                <Field
                  check
                  key={k}
                  disabled={h.demo}
                  label={i ? "启用已审核图片外发" : "启用外部服务"}
                  value={settings[k]}
                  onChange={(v) => edit({ ...settings, [k]: v })}
                />
              ))}
            </div>
            <div className="two">
              {["text", "vision"].map((k, i) => (
                <div key={k}>
                  <h3>{i ? "多模态模型" : "文本模型"}</h3>
                  {["provider", "url", "model", "secret", "stream"].map(
                    (j, n) => (
                      <Field
                        disabled={h.demo}
                        key={j}
                        label={
                          [
                            "提供商",
                            "接口前缀",
                            "模型名",
                            "密钥",
                            "流式接收问题",
                          ][n]
                        }
                        check={j === "stream"}
                        {...(j === "secret" ? { type: "password" } : {})}
                        placeholder={
                          j === "secret" && settings[k].configured
                            ? "已设置，留空保留"
                            : ""
                        }
                        value={settings[k][j]}
                        onChange={(v) =>
                          edit({ ...settings, [k]: { ...settings[k], [j]: v } })
                        }
                      />
                    ),
                  )}
                </div>
              ))}
            </div>
            <div className="two">
              {["daily", "timeout", "retries", "max_tokens"].map((k, i) => (
                <Field
                  key={k}
                  type="number"
                  label={
                    [
                      "每日总请求次数上限（含重试）",
                      "超时秒数",
                      "最大重试次数",
                      "每次输出 Token 上限",
                    ][i]
                  }
                  value={settings[k]}
                  onChange={(v) => edit({ ...settings, [k]: v })}
                />
              ))}
            </div>
            <div className="courseActions">
              <Btn
                kind="primary"
                onClick={() =>
                  run(async () => {
                    const x = structuredClone(settings);
                    delete x.text.configured;
                    delete x.vision.configured;
                    await api("admin/settings", x, "PUT");
                    await reload();
                  }, "已更新设置")
                }
              >
                保存系统配置
              </Btn>
            </div>
          </>
        )}
        {page === 2 && (
          <div
            className="scroll logTable"
            aria-label="操作日志"
            role="region"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>用户编号</th>
                  <th>操作</th>
                  <th>对象</th>
                </tr>
              </thead>
              <tbody>
                {a.logs.map((v, i) => (
                  <tr key={i}>
                    <td>{fmt(v.created)}</td>
                    <td>{v.actor}</td>
                    <td>{v.action}</td>
                    <td>{v.subject}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {page === 3 && (
          <div
            className="scroll logTable"
            aria-label="模型日志"
            role="region"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>模块</th>
                  <th>模型</th>
                  <th>状态</th>
                  <th>费用</th>
                  <th>请求明细</th>
                </tr>
              </thead>
              <tbody>
                {a.calls.map((v) => (
                  <tr key={v.id}>
                    <td>{fmt(v.created)}</td>
                    <td>
                      {
                        {
                          case: "案例",
                          parse: "材料",
                          plan: "规划",
                          question: "提问",
                          answer: "评议",
                          score: "评分",
                          feedback: "反馈",
                        }[v.module]
                      }
                    </td>
                    <td>{v.details.model}</td>
                    <td>{v.details.status}</td>
                    <td>{String(v.details.cost)}</td>
                    <td>
                      <Btn
                        onClick={() =>
                          run(async () =>
                            detail(await api("admin/calls/" + v.id)),
                          )
                        }
                      >
                        查看
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!a.calls.length && <Empty />}
          </div>
        )}
        {page === 4 && (
          <>
            <h2>数据备份与恢复</h2>
            <p>
              备份包含数据库及学生文件，请保管在受限目录。恢复工具会校验哈希和环境，并写入全新目录。恢复前请停服，具体命令见部署手册。
            </p>
            <Btn
              kind="primary"
              onClick={() =>
                run(async () => {
                  await api("admin/backup", {});
                  await reload();
                }, "已备份")
              }
            >
              生成备份
            </Btn>
            {a.backups.map((v) => (
              <p key={v}>
                <a href={"/api/admin/backup/" + v}>{v}</a>
              </p>
            ))}
            <pre>python -m app.backup --restore 备份路径 --target 新目录</pre>
          </>
        )}
      </section>
      {raw && (
        <Modal title="模型原始返回与参数" close={() => detail(null)} wide>
          <pre>{JSON.stringify(raw, null, 2)}</pre>
        </Modal>
      )}
      {account && (
        <Modal
          title={account.id ? "管理 " + account.name : "创建用户"}
          close={() => user(null)}
        >
          {account.id ? (
            <Field
              check
              label="启用账号"
              value={account.enabled}
              onChange={(v) => user({ ...account, enabled: v })}
            />
          ) : (
            ["name", "login", "role"].map((k, i) => (
              <Field
                key={k}
                label={["姓名", "登录账号", "角色"][i]}
                options={
                  k === "role"
                    ? Object.entries(labels).map(([id, name]) => ({ id, name }))
                    : undefined
                }
                value={account[k]}
                onChange={(v) => user({ ...account, [k]: v })}
              />
            ))
          )}
          <Field
            label={account.id ? "重设密码（留空不改）" : "初始密码"}
            type="password"
            value={account.password}
            onChange={(v) => user({ ...account, password: v })}
          />
          <Btn kind="primary" onClick={save}>
            保存
          </Btn>
        </Modal>
      )}
    </>
  );
}
