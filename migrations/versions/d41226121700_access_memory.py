"""Student expiry and private discussion memory."""

import time
import sqlalchemy as sa
from alembic import op

revision = "d41226121700"
down_revision = "c7a202612172"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("expires_at", sa.BigInteger()))
    op.add_column("users", sa.Column("sponsor", sa.String(40)))
    op.execute(
        sa.text("UPDATE users SET expires_at=:endtime WHERE role='student'").bindparams(
            endtime=int(time.time()) + 150 * 86400
        )
    )
    op.execute(
        sa.text(
            """UPDATE users SET sponsor=(SELECT MIN(c.owner) FROM members m JOIN groups g ON m.group_id=g.id JOIN courses c ON c.id=g.course WHERE m.student=users.id HAVING COUNT(DISTINCT c.owner)=1) WHERE role='student'"""
        )
    )
    op.create_table(
        "prep_dialogues",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("student", sa.String(40), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("memory", sa.JSON(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
    )
    op.create_index("ix_prep_dialogues_student", "prep_dialogues", ["student"])


def downgrade():
    op.drop_table("prep_dialogues")
    op.drop_column("users", "sponsor")
    op.drop_column("users", "expires_at")
