"""The /api/balance endpoints behind the /?balance page."""
import time

from fastapi.testclient import TestClient

from net.app import create_app


def _wait(client, name, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        run = client.get(f"/api/balance/runs/{name}").json()
        if run["status"] != "running":
            return run
        time.sleep(0.2)
    raise AssertionError("the run never finished")


def test_a_run_plays_and_reports_its_statistics(tmp_path):
    app = create_app(runs_dir=tmp_path)
    with TestClient(app) as client:
        r = client.post("/api/balance/runs", json={"name": "t1", "games": 30, "players": "5"})
        assert r.status_code == 200 and r.json() == {"name": "t1"}
        run = _wait(client, "t1")
        assert run["status"] == "done" and run["done"] == 30
        stats = run["stats"]
        assert stats["games"] == 30 and stats["players"] == {"5": 30}
        assert stats["heroes"] and {"id", "edge", "edge_ci", "by_role", "skills"} <= set(stats["heroes"][0])
        assert (tmp_path / "t1" / "summary.txt").exists()
        # filtered by table size, listed, then deleted
        assert client.get("/api/balance/runs/t1?players=6").json()["stats"]["games"] == 0
        assert [x["name"] for x in client.get("/api/balance/runs").json()] == ["t1"]
        assert client.post("/api/balance/runs", json={"name": "t1", "games": 5}).status_code == 409  # (name taken)
        assert client.delete("/api/balance/runs/t1").status_code == 200
        assert not (tmp_path / "t1").exists()
        app.state.balance.shutdown()


def test_bad_requests_are_refused(tmp_path):
    app = create_app(runs_dir=tmp_path)
    with TestClient(app) as client:
        assert client.post("/api/balance/runs", json={"games": 0}).status_code == 400
        assert client.post("/api/balance/runs", json={"players": "3"}).status_code == 400
        assert client.post("/api/balance/runs", json={"name": "../x"}).status_code == 400
        assert client.get("/api/balance/runs/nope").status_code == 404
    # only the machine running the server may use it
    with TestClient(app, client=("203.0.113.5", 5000)) as outsider:
        assert outsider.get("/api/balance/runs").status_code == 403


def test_sgs_balance_0_turns_the_runs_off_even_for_localhost(tmp_path, monkeypatch):
    # (the Docker image sets it: behind a proxy, "localhost" could be a forged header)
    monkeypatch.setenv("SGS_BALANCE", "0")
    app = create_app(runs_dir=tmp_path)
    with TestClient(app) as client:
        assert client.get("/api/balance/runs").status_code == 403
        assert client.post("/api/balance/runs", json={"name": "t1", "games": 5}).status_code == 403
        assert not any(tmp_path.iterdir())  # nothing written
