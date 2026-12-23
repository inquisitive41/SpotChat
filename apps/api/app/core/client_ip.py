from fastapi import Request

LOOPBACK = {"127.0.0.1", "::1", "localhost"}


def client_ip(request: Request) -> str:
    """The visitor's address behind the local nginx (app.spotchat.uz passes through it twice).

    Proxy headers are trusted only when the request comes from this machine. The rightmost
    X-Forwarded-For entry that is not a loopback address was added by our own nginx;
    entries to its left come from the client and can be forged.
    """
    host = request.client.host if request.client else "unknown"
    if host not in LOOPBACK:
        return host
    for entry in reversed(request.headers.get("x-forwarded-for", "").split(",")):
        entry = entry.strip()
        if entry and entry not in LOOPBACK:
            return entry
    real_ip = (request.headers.get("x-real-ip") or "").strip()
    return real_ip if real_ip and real_ip not in LOOPBACK else host
