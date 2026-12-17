from alembic import context
from app.db import engine, Base

with engine.connect() as con:
    context.configure(
        connection=con, target_metadata=Base.metadata, render_as_batch=True
    )
    with context.begin_transaction():
        context.run_migrations()
