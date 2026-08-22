import httpx
import json

def test_login():
    url = "http://127.0.0.1:3000/api/v1/auth/telegram"
    payload = {
        "initData": "query_id=AAHAAAAAA&user=%7B%22id%22%3A987654321%2C%22first_name%22%3A%22Guest%22%2C%22username%22%3A%22guest_user%22%7D&auth_date=1700000000&hash=mocked_hash_value"
    }
    
    print(f"Sending POST request to {url}...")
    try:
        response = httpx.post(url, json=payload, timeout=5.0)
        print(f"Status Code: {response.status_code}")
        print("Response Headers:", response.headers)
        print("Response Body:")
        print(json.dumps(response.json(), indent=2, ensure_ascii=False))
    except Exception as e:
        print(f"Failed to connect or request failed: {e}")

if __name__ == "__main__":
    test_login()
