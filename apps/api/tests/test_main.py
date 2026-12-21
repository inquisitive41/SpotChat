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
