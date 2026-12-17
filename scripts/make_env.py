"""Create first-run credentials without printing them or overwriting an existing configuration."""

import base64
import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[1]
src = (root / ".env.example").read_text(encoding="utf8")
for k, v in dict(
    POSTGRES_PASSWORD=secrets.token_hex(24),
    NDA_ADMIN_PASSWORD=secrets.token_urlsafe(21),
    NDA_MASTER_KEY=base64.urlsafe_b64encode(secrets.token_bytes(32)).decode(),
).items():
    src = src.replace(k + "=\n", k + "=" + v + "\n")
with (root / ".env").open("x", encoding="utf8") as f:
    f.write(src)
print("首次配置写入 .env。请限制访问并将主密钥分开保管。")
