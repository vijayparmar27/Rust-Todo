#!/usr/bin/env bash
set -euo pipefail

# Runs the complete 11-step assessment workflow against a live TaskFlow API.
# Requires: python3, running PostgreSQL + Redis, and running backend on API_URL.

API_URL="${API_URL:-http://127.0.0.1:8080}"
ADMIN_EMAIL="${SEED_ADMIN_EMAIL:-admin@example.com}"
ADMIN_PASSWORD="${SEED_ADMIN_PASSWORD:-AdminPass123!}"
STAFF_EMAIL="${SEED_STAFF_EMAIL:-jamesbond@example.com}"
STAFF_PASSWORD="${SEED_STAFF_PASSWORD:-BondPass007!}"

API_URL="$API_URL" \
ADMIN_EMAIL="$ADMIN_EMAIL" \
ADMIN_PASSWORD="$ADMIN_PASSWORD" \
STAFF_EMAIL="$STAFF_EMAIL" \
STAFF_PASSWORD="$STAFF_PASSWORD" \
python3 - <<'PY'
import json, os, sys, urllib.error, urllib.request

api = os.environ["API_URL"].rstrip("/")
admin_email = os.environ["ADMIN_EMAIL"]
admin_password = os.environ["ADMIN_PASSWORD"]
staff_email = os.environ["STAFF_EMAIL"]
staff_password = os.environ["STAFF_PASSWORD"]

def req(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    r = urllib.request.Request(f"{api}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r) as resp:
            return resp.status, json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode())

def fail(msg):
    print(f"FAIL: {msg}", file=sys.stderr)
    sys.exit(1)

s, ready = req("GET", "/ready")
if s != 200: fail(f"/ready returned {s}: {ready}")
print(f"[OK] /ready -> {ready}")

# 1. Seed users
s, seed = req("POST", "/seed/users")
if s != 200: fail(f"seed failed {s}: {seed}")
print(f"[OK] 1. Seeded {len(seed['users'])} users")

# 2-4. Admin login -> dev email code -> verify 2FA
s, admin_login = req("POST", "/auth/login", {"email": admin_email, "password": admin_password})
if s != 200 or "access_token" in admin_login: fail(f"admin login invalid: {s} {admin_login}")
s, admin_log = req("GET", f"/dev/email-logs/latest?email={admin_email}")
if s != 200: fail(f"admin email log failed: {s} {admin_log}")
s, admin_auth = req("POST", "/auth/verify-2fa", {
    "login_challenge_id": admin_login["login_challenge_id"],
    "code": admin_log["verification_code"],
})
if s != 200 or "access_token" not in admin_auth: fail(f"admin verify failed: {s} {admin_auth}")
admin_token = admin_auth["access_token"]
print(f"[OK] 2-4. Admin 2FA complete (code={admin_log['verification_code']})")

# 5. Create 5 tasks
specs = [
    ("Audit JWT verification middleware", "Ensure expired tokens return 401.", "todo", "high"),
    ("Verify Redis cache invalidation", "Evict old and new assignee keys.", "todo", "medium"),
    ("Document API validation curl steps", "Add commands to README.", "todo", "low"),
    ("Review PostgreSQL index coverage", "Check assigned_to_id query plans.", "in_progress", "medium"),
    ("Draft production env checklist", "Disable dev helpers outside dev.", "todo", "low"),
]
task_ids = []
for title, desc, st, pr in specs:
    s, task = req("POST", "/tasks", {"title": title, "description": desc, "status": st, "priority": pr}, admin_token)
    if s != 201: fail(f"create task failed: {s} {task}")
    task_ids.append(task["id"])
print(f"[OK] 5. Created {len(task_ids)} tasks")

# 6. Assign 3 tasks to James Bond
s, assigned = req("POST", "/tasks/assign", {"task_ids": task_ids[:3], "assignee_email": staff_email}, admin_token)
if s != 200: fail(f"assign failed: {s} {assigned}")
print(f"[OK] 6. Assigned 3 tasks to {staff_email}")

# 7-8. Staff login -> dev email code -> verify 2FA
s, staff_login = req("POST", "/auth/login", {"email": staff_email, "password": staff_password})
if s != 200 or "access_token" in staff_login: fail(f"staff login invalid: {s} {staff_login}")
s, staff_log = req("GET", f"/dev/email-logs/latest?email={staff_email}")
if s != 200: fail(f"staff email log failed: {s} {staff_log}")
s, staff_auth = req("POST", "/auth/verify-2fa", {
    "login_challenge_id": staff_login["login_challenge_id"],
    "code": staff_log["verification_code"],
})
if s != 200 or "access_token" not in staff_auth: fail(f"staff verify failed: {s} {staff_auth}")
staff_token = staff_auth["access_token"]
print(f"[OK] 7-8. Staff 2FA complete (code={staff_log['verification_code']})")

# 9. Staff create task -> 403 Forbidden
s, forbidden = req("POST", "/tasks", {"title": "Blocked", "status": "todo", "priority": "high"}, staff_token)
if s != 403: fail(f"expected 403 for staff task create, got {s}: {forbidden}")
print(f"[OK] 9. Staff POST /tasks blocked with 403: {forbidden['error']['message']}")

# 10-11. View my tasks (call twice to verify cache.hit false -> true)
s, view1 = req("GET", "/tasks/view-my-tasks", token=staff_token)
if s != 200 or view1["cache"]["hit"] is not False:
    fail(f"expected cache.hit=false on first call, got {s} {view1}")
print("[OK] 10. GET /tasks/view-my-tasks (1st call, cache.hit=false):")
print(json.dumps(view1, indent=2))

s, view2 = req("GET", "/tasks/view-my-tasks", token=staff_token)
if s != 200 or view2["cache"]["hit"] is not True:
    fail(f"expected cache.hit=true on second call, got {s} {view2}")
print(f"[OK] 11. GET /tasks/view-my-tasks (2nd call, cache.hit={view2['cache']['hit']})")
PY
