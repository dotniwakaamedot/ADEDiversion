"""Report aggregate structure only; never print config text, names or paths."""
import json
import os
import pathlib
import tomllib


def main():
    home = pathlib.Path(os.environ.get("CODEX_HOME") or pathlib.Path(os.environ["USERPROFILE"]) / ".codex")
    target = home / "config.toml"
    if not target.is_file():
        print(json.dumps({"config": "not-found"}))
        return
    with target.open("rb") as stream:
        data = tomllib.load(stream)
    mcp = data.get("mcp_servers", {})
    if not isinstance(mcp, dict):
        print(json.dumps({"config": "unsupported-mcp-structure"}))
        return
    counts = {"enabled_or_default": 0, "explicitly_disabled": 0, "unknown": 0}
    transports = {"local_command": 0, "remote_url": 0, "other": 0}
    for entry in mcp.values():
        if not isinstance(entry, dict):
            counts["unknown"] += 1
            transports["other"] += 1
        elif entry.get("enabled", True) is True:
            counts["enabled_or_default"] += 1
        elif entry.get("enabled") is False:
            counts["explicitly_disabled"] += 1
        else:
            counts["unknown"] += 1
        if isinstance(entry, dict):
            if isinstance(entry.get("command"), str):
                transports["local_command"] += 1
            elif isinstance(entry.get("url"), str):
                transports["remote_url"] += 1
            else:
                transports["other"] += 1
    hooks = data.get("hooks")
    features = data.get("features")
    feature = features.get("hooks") if isinstance(features, dict) else None
    def walk(value):
        if isinstance(value, dict):
            yield value
            for child in value.values():
                yield from walk(child)
        elif isinstance(value, list):
            for child in value:
                yield from walk(child)
    hook_tables = list(walk(hooks))
    hook_commands = sum(1 for table in hook_tables if isinstance(table.get("command"), str) and bool(table["command"]))
    hook_session_start = any(any(key.replace("_", "").lower() == "sessionstart" for key in table) for table in hook_tables)
    hook_file = home / "hooks.json"
    hook_file_state = "absent"
    hook_file_command_count = None
    hook_file_session_start = None
    if hook_file.is_file():
        try:
            with hook_file.open("r", encoding="utf-8") as stream:
                hook_doc = json.load(stream)
            tables = list(walk(hook_doc))
            hook_file_command_count = sum(1 for table in tables if isinstance(table.get("command"), str) and bool(table["command"]))
            hook_file_session_start = any(any(key.replace("_", "").lower() == "sessionstart" for key in table) for table in tables)
            hook_file_state = "parsed"
        except Exception:
            hook_file_state = "unavailable-or-invalid"
    output = {
        "config": "parsed",
        "mcp_count": len(mcp),
        "mcp_enabled_or_default": counts["enabled_or_default"],
        "mcp_explicitly_disabled": counts["explicitly_disabled"],
        "mcp_unknown": counts["unknown"],
        "mcp_local_command_count": transports["local_command"],
        "mcp_remote_url_count": transports["remote_url"],
        "mcp_other_count": transports["other"],
        "hooks_present": hooks is not None,
        "hooks_kind": "table" if isinstance(hooks, dict) else "absent" if hooks is None else "other",
        "hooks_entry_count": len(hooks) if isinstance(hooks, dict) else None,
        "inline_hook_command_count": hook_commands,
        "inline_session_start_present": hook_session_start,
        "user_hooks_json_state": hook_file_state,
        "user_hooks_json_command_count": hook_file_command_count,
        "user_hooks_json_session_start": hook_file_session_start,
        "features_hooks": "enabled" if feature is True else "disabled" if feature is False else "unspecified-or-unknown",
    }
    print(json.dumps(output, separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print('{"config":"unavailable-or-invalid"}')
