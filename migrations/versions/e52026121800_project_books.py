"""Private project workbooks for students, isolated from teacher submissions."""

import sqlalchemy as sa
from alembic import op

revision = "e52026121800"
down_revision = "d41226121700"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "project_books",
        sa.Column(
            "student",
            sa.String(40),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("content", sa.JSON(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
    )


def downgrade():
    op.drop_table("project_books")
