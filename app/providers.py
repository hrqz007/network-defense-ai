"""Public endpoint presets. The personal edition never accepts an arbitrary host."""

from urllib.parse import urlsplit
import re
import asyncio
import socket
import ipaddress
import httpx
from fastapi import HTTPException

PRESETS = {
    "deepseek": dict(
        name="DeepSeek",
        url="https://api.deepseek.com",
        model="deepseek-flash",
        vision="deepseek-flash",
        keys="https://platform.deepseek.com/api_keys",
        docs="https://api-docs.deepseek.com/zh-cn/guides/vision/",
    ),
    "qwen": dict(
        name="通义千问 · 百炼北京",
        url="https://dashscope.aliyuncs.com/compatible-mode/v1",
        model="qwen-plus",
        vision="qwen3-vl-plus",
        keys="https://help.aliyun.com/zh/model-studio/get-api-key",
        docs="https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope",
    ),
    "kimi": dict(
        name="Kimi",
        url="https://api.moonshot.cn/v1",
        model="kimi-k3.1-pro",
        vision="kimi-k3.1-pro",
        keys="https://platform.kimi.com/docs/get-api-key",
        docs="https://platform.kimi.com/docs/guide/kimi-k3-1-pro-quickstart",
    ),
    "glm": dict(
        name="智谱 GLM",
        url="https://open.bigmodel.cn/api/paas/v4",
        model="glm-4.6v",
        vision="glm-4.6v",
        keys="https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
        docs="https://docs.bigmodel.cn/cn/guide/models/vlm/glm-4.6v",
    ),
    "openai": dict(
        name="OpenAI",
        url="https://api.openai.com/v1",
        model="gpt-4.1-mini",
        vision="gpt-4.1-mini",
        keys="https://platform.openai.com/api-keys",
        docs="https://developers.openai.com/api/docs/models/gpt-4.1-mini",
    ),
}


def endpoint(provider, workspace=""):
    if provider not in PRESETS:
        raise HTTPException(422, "请在列表中选择服务商")
    preset = PRESETS[provider].copy()
    if workspace:
        if provider != "qwen" or not re.fullmatch(
            r"[a-z0-9][a-z0-9-]{0,60}[a-z0-9]", workspace
        ):
            raise HTTPException(422, "请核对百炼北京业务空间 ID，只需填写 ID")
        preset["url"] = (
            f"https://{workspace}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
        )
    return preset


def tune(body, url):
    host = urlsplit(url).hostname or ""
    if host == "api.deepseek.com" and body["model"].startswith("deepseek-"):
        body["thinking"] = {"type": "disabled"}
    if host == "dashscope.aliyuncs.com" or host.endswith(
        ".cn-beijing.maas.aliyuncs.com"
    ):
        body["enable_thinking"] = False
    if host == "api.moonshot.cn" and body["model"].startswith("kimi-k3"):
        body.pop("temperature", None)
        body["reasoning_effort"] = "low"
        body["max_tokens"] = max(8192, body["max_tokens"])
    if host == "open.bigmodel.cn":
        body.pop("temperature", None)
    return body


def public_host(url):
    """Reject a provider name that resolves to a local or private machine."""
    host = urlsplit(url).hostname
    resolves = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not resolves or not all(
        ipaddress.ip_address(v[4][0]).is_global for v in resolves
    ):
        raise HTTPException(
            502, "服务地址未指向公网，已停止发送。请检查 DNS 或网络设置。"
        )


async def complete(profile, system, user, images=(), probe=False):
    service = endpoint(profile["provider"], profile.get("workspace", ""))
    model = service["vision" if images else "model"]
    content = user
    if images:
        content = [{"type": "text", "text": user}] + [
            {"type": "image_url", "image_url": {"url": p}} for p in images
        ]
    body = tune(
        dict(
            model=model,
            max_tokens=384 if probe else 4800,
            stream=False,
            temperature=0.35,
            messages=[
                dict(role="system", content=system),
                dict(role="user", content=content),
            ],
        ),
        service["url"],
    )
    if profile["provider"] == "deepseek" and not probe:
        body["response_format"] = {"type": "json_object"}
    try:
        async with asyncio.timeout(135):
            await asyncio.to_thread(public_host, service["url"])
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(125, connect=12),
                trust_env=False,
                follow_redirects=False,
            ) as client:
                r = await client.post(
                    service["url"] + "/chat/completions",
                    headers={"Authorization": "Bearer " + profile["key"]},
                    json=body,
                )
                if r.status_code != 200:
                    detail = {
                        400: "服务商拒绝了输入，请检查图片大小、模型权限或可用区域。",
                        401: "API Key 无效或已失效，请重新填写所选服务商的密钥。",
                        402: "余额不足，请检查服务商账户。",
                        403: "当前密钥没有该模型的使用权限，请检查账户和区域。",
                        404: "模型或接口不可用，请检查服务商公告或百炼业务空间。",
                        413: "材料过大，请缩小图片或精简文字。",
                        429: "服务商额度不足或请求过快，请检查用量后再试。",
                    }
                    raise HTTPException(
                        502,
                        f"{service['name']}（{r.status_code}）"
                        + detail.get(r.status_code, "暂时不可用，请稍后再试。"),
                    )
                data = r.json()
                message = data["choices"][0]["message"]["content"]
                if not isinstance(message, str) or (probe and not message.strip()):
                    raise ValueError()
                usage = data.get("usage") or {}
                count = usage.get("total_tokens")
                return message.strip(), dict(
                    model=model, tokens=count if isinstance(count, int) else None
                )
    except (TimeoutError, httpx.TimeoutException) as e:
        raise HTTPException(
            504, "等待模型超时，答辩进度未改变。可稍后重试，服务商可能已计费。"
        ) from e
    except (OSError, httpx.HTTPError) as e:
        raise HTTPException(
            502, "无法连接所选模型服务，请检查网络。没有自动重试。"
        ) from e
    except (KeyError, ValueError, TypeError, IndexError, AttributeError) as e:
        raise HTTPException(
            502, "服务没有返回可用的回答，请核对模型状态后重试。"
        ) from e
