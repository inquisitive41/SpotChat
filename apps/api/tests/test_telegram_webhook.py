import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)
URL = "/api/v1/telegram/webhook"
SECRET = {"X-Telegram-Bot-Api-Secret-Token": "test-secret"}

@pytest.fixture(autouse=True)
def webhook_secret(monkeypatch):
    monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", "test-secret")

def update(text, chat_type="private"):
    return {"update_id": 1, "message": {"chat": {"id": 7, "type": chat_type}, "text": text}}

@pytest.mark.parametrize("text", ["/start", "/start ref123", "/start@Spot_Chat_bot"])
def test_start_replies_with_web_app_button(text):
    body = client.post(URL, json=update(text), headers=SECRET).json()
    assert body["method"] == "sendMessage"
    assert body["chat_id"] == 7
    assert body["reply_markup"]["inline_keyboard"][0][0]["web_app"]["url"].startswith("https://")

@pytest.mark.parametrize("payload", [update("salom"), update("/started"), update("/start", "group"), {"update_id": 1}])
def test_other_updates_are_ignored(payload):
    response = client.post(URL, json=payload, headers=SECRET)
    assert response.status_code == 200
    assert response.json() == {}

def test_invalid_or_unset_secret_is_rejected(monkeypatch):
    assert client.post(URL, json=update("/start")).status_code == 403
    assert client.post(URL, json=update("/start"), headers={"X-Telegram-Bot-Api-Secret-Token": "x"}).status_code == 403
    monkeypatch.delenv("TELEGRAM_WEBHOOK_SECRET")
    assert client.post(URL, json=update("/start"), headers=SECRET).status_code == 403


def test_inline_query_offers_web_app_button():
    body = client.post(URL, json={"update_id": 2, "inline_query": {"id": "42", "query": ""}}, headers=SECRET).json()
    assert body["method"] == "answerInlineQuery"
    assert body["inline_query_id"] == "42"
    assert body["results"] == []
    assert body["button"]["web_app"]["url"].startswith("https://")


def test_bot_username_is_public(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_USERNAME", "@spot_bot")
    assert client.get("/api/v1/telegram/bot").json() == {"data": {"username": "spot_bot"}}
    monkeypatch.delenv("TELEGRAM_BOT_USERNAME")
    assert client.get("/api/v1/telegram/bot").json() == {"data": {"username": "Spot_Chat_bot"}}
