"""Tencent SCF timer entry point. Only claim one leased job per invocation."""
import json
import os
import urllib.request


def post(service, path, payload, timeout):
    origin = os.environ[service + "_ORIGIN"].rstrip("/")
    if not origin.startswith("https://"):
        raise ValueError("HTTPS required")
    headers = {"Content-Type": "application/json",
               "Authorization": "Bearer " + os.environ[service + "_TOKEN"]}
    request = urllib.request.Request(origin + path, json.dumps(payload).encode(), headers)
    with urllib.request.urlopen(request, timeout=timeout) as result:
        return json.load(result)


def main_handler(event, context):
    job = post("WORKER", "/internal/claim", {}, 25)
    if not job:
        return {"state": "idle"}
    response = {"ID": job["ID"], "Lease": job["Lease"], "Phase": "failed"}
    try:
        task = {"prompt": job["Prompt"], "files": job.get("Files")}
        approved = post("RUNTIME", "/inspect", task, 15)
        if approved.get("allow") is True:
            artifact = post("RUNTIME", "/build", task, 540)
            if artifact.get("verified") is True:
                response.update(Phase="ready", Files=artifact["files"],
                                HTML=artifact["html"], Tokens=artifact["tokens"])
    finally:
        post("WORKER", "/internal/finish", response, 25)
    return {"id": job["ID"], "state": response["Phase"]}
