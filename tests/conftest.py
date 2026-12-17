import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["NDA_DATA"] = tempfile.mkdtemp(prefix="nda-test-")
os.environ["NDA_MODE"] = "demo"
os.environ["NDA_DEMO_DATABASE_URL"] = ""
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="session")
def client():
    with TestClient(app, headers={"x-nda": "1"}) as c:
        yield c
