#!/usr/bin/env python3
"""Read-only, redacted pattern scan of reachable Git blobs. No credential validation."""
import base64
import collections
import json
import re
import subprocess
import sys

rules = {
    "stripe-secret": rb"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}\b",
    "stripe-webhook": rb"\bwhsec_[A-Za-z0-9]{24,}\b",
    "supabase-secret": rb"\bsb_secret_[A-Za-z0-9_-]{20,}\b",
    "github-token": rb"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b",
    "google-oauth-refresh": rb"\b1//[A-Za-z0-9_-]{30,}\b",
    "google-oauth-secret": rb"\bGOCSPX-[A-Za-z0-9_-]{20,}\b",
    "google-api-key": rb"\bAIza[A-Za-z0-9_-]{35}\b",
    "aws-access-key": rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    "private-key": rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----",
    "tavily-key": rb"\btvly-[A-Za-z0-9_-]{24,}\b",
    "openai-key": rb"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b",
}
compiled = {name: re.compile(pattern) for name, pattern in rules.items()}
jwt = re.compile(rb"\beyJ[A-Za-z0-9_-]{8,}\.([A-Za-z0-9_-]{12,})\.[A-Za-z0-9_-]{16,}\b")

def git(*args):
    return subprocess.check_output(["git", *args])

def findings(data):
    # Decode only the JWT payload locally; never print payloads or tokens.
    names = {name for name, pattern in compiled.items() if pattern.search(data)}
    for m in jwt.finditer(data):
        try:
            part = m.group(1)
            payload = json.loads(base64.urlsafe_b64decode(part + b"=" * (-len(part) % 4)))
            if isinstance(payload, dict) and payload.get("role") == "service_role":
                names.add("supabase-service-role-jwt")
        except (ValueError, TypeError, UnicodeError):
            pass
    return sorted(names)

def main():
    if git("rev-parse", "--is-shallow-repository").strip() != b"false":
        raise SystemExit("Incomplete history: shallow clone")
    objects = {}
    for line in git("rev-list", "--objects", "--all", "HEAD").splitlines():
        oid, _, path = line.partition(b" ")
        objects.setdefault(oid, path)
    # The batch protocol avoids command arguments containing repository contents.
    proc = subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    hits = []
    counts = collections.Counter()
    for oid, path in objects.items():
        proc.stdin.write(oid + b"\n")
        proc.stdin.flush()
        header = proc.stdout.readline().split()
        if len(header) != 3:
            raise SystemExit("Git object read failed")
        kind, size = header[1], int(header[2])
        data = proc.stdout.read(size)
        if len(data) != size or proc.stdout.read(1) != b"\n":
            raise SystemExit("Incomplete Git object")
        if kind != b"blob":
            continue
        counts["blobs"] += 1
        # Scan bytes even for binary objects; no raw content is printed.
        for rule in findings(data):
            # Reviewed exact historical blob: test/gmail-oauth.test.js, mockSecret
            # used solely for encryption round-trip with a fictional refresh token.
            # No filename-wide or pattern-wide exclusions.
            if oid == b"e7421acdea0e9468eefae3e0369609da4d064940" and rule == "google-oauth-secret":
                counts["reviewed_test_matches"] += 1
                continue
            counts["matches"] += 1
            # The scanner's own regex definitions must not count as real values.
            # Output object IDs only, not filenames or content, to avoid disclosure.
            hits.append({"rule": rule, "object": oid.decode("ascii")})
    proc.stdin.close()
    if proc.wait() != 0:
        raise SystemExit("Git object read failed")
    print(json.dumps({"scope":"reachable Git blobs from fetched refs and HEAD","blobs":counts["blobs"],"pattern_matches":counts["matches"],"reviewed_test_matches":counts["reviewed_test_matches"],"findings":hits[:100],"truncated":len(hits)>100}, indent=2))
    return 1 if hits else 0

if __name__ == "__main__":
    sys.exit(main())
