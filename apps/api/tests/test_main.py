import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.core.security import verify_telegram_init_data, create_access_token, decode_access_token

client = TestClient(app)

def test_root_endpoint():
    response = client.get("/")
    assert response.status_code == 200
    assert response.json() == {
        "status": "online",
        "service": "SPOT CHAT API",
        "engine": "Python/FastAPI"
    }

def test_mock_signature_rejected_in_production(monkeypatch):
    mock_init_data = "user=%7B%22id%22%3A987654321%7D&hash=mocked_hash_value"
    monkeypatch.delenv("DEMO_AUTH_ENABLED", raising=False)
    monkeypatch.delenv("ENV", raising=False)
    monkeypatch.delenv("NODE_ENV", raising=False)
    assert verify_telegram_init_data(mock_init_data)["is_valid"] is False

    monkeypatch.setenv("DEMO_AUTH_ENABLED", "true")
    monkeypatch.setenv("ENV", "production")
    assert verify_telegram_init_data(mock_init_data)["is_valid"] is False

def test_telegram_signature_validation(monkeypatch):
    monkeypatch.setenv("DEMO_AUTH_ENABLED", "true")
    monkeypatch.delenv("ENV", raising=False)
    monkeypatch.delenv("NODE_ENV", raising=False)
    # Test valid mock initData signature
    mock_init_data = "query_id=AAHAAAAAA&user=%7B%22id%22%3A987654321%2C%22first_name%22%3A%22Guest%22%2C%22username%22%3A%22guest_user%22%7D&auth_date=1700000000&hash=mocked_hash_value"
    res = verify_telegram_init_data(mock_init_data)
    assert res["is_valid"] is True
    assert res["user"]["id"] == 987654321
    assert res["user"]["first_name"] == "Guest"

    # Test invalid initData signature
    invalid_init_data = "query_id=AAHAAAAAA&user=%7B%22id%22%3A9%7D&hash=invalid_hash"
    res_invalid = verify_telegram_init_data(invalid_init_data)
    assert res_invalid["is_valid"] is False

def test_jwt_generation_and_decoding():
    user_id = 42
    token = create_access_token(user_id)
    assert isinstance(token, str)

    decoded_id = decode_access_token(token)
    assert decoded_id == user_id

    # Test invalid token decode
    assert decode_access_token("invalid_token_string") is None

def test_auth_login_endpoint_validation():
    # Test missing payload returns 422 Unprocessable Entity
    response = client.post("/api/v1/auth/telegram", json={})
    assert response.status_code == 422

    # Test invalid authentication signature returns 401 Unauthorized
    response_unauth = client.post(
        "/api/v1/auth/telegram", 
        json={"initData": "user=123&hash=invalid_hash"}
    )
    assert response_unauth.status_code == 401
    assert response_unauth.json()["error"]["code"] == "AUTH_INVALID"

def test_presence_requires_auth():
    assert client.post("/api/v1/me/presence").status_code == 401


def test_notification_falls_back_when_telegram_unreachable(monkeypatch):
    import asyncio
    from app.services import notifications

    calls = []

    async def direct(payload):
        calls.append("direct")
        return None  # could not connect

    async def pg_net(payload):
        calls.append("pg_net")
        return True

    async def relay(payload):
        calls.append("relay")
        return True

    monkeypatch.setattr(notifications, "_send_direct", direct)
    monkeypatch.setattr(notifications, "_send_pg_net", pg_net)
    monkeypatch.setattr(notifications, "_send_relay", relay)
    assert asyncio.run(notifications.deliver({"chat_id": 1, "text": "t", "button_text": "b", "url": "u"})) is True
    assert calls == ["direct", "pg_net"]
    assert notifications.status["lastDelivery"]["via"] == "pg_net"


def test_notify_status_has_no_secrets(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:SECRET")
    body = client.get("/api/v1/telegram/notify-status").json()["data"]
    assert "SECRET" not in str(body) and "direct" in body


def test_client_ip_behind_two_local_proxies():
    from starlette.requests import Request
    from app.core.client_ip import client_ip

    def make(host, headers):
        return Request({
            "type": "http", "client": (host, 1),
            "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
        })

    assert client_ip(make("203.0.113.9", {"X-Forwarded-For": "1.1.1.1"})) == "203.0.113.9"
    # app.spotchat.uz -> spotchat.uz -> API: forged entry on the left is ignored
    assert client_ip(make("127.0.0.1", {"X-Forwarded-For": "6.6.6.6, 198.51.100.7, 127.0.0.1", "X-Real-IP": "127.0.0.1"})) == "198.51.100.7"
    assert client_ip(make("127.0.0.1", {"X-Real-IP": "198.51.100.8"})) == "198.51.100.8"
