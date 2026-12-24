"""Read config and eligible first-token local script sources; print fixed categories.

No configured command is executed and no credential file is opened. An absent
lexical indicator never proves that a command cannot access the network.
"""
import json
import os
import pathlib
import re
import tomllib

NETWORK = re.compile(r'(?i)(https?://|wss?://|\b(?:curl|wget|invoke-webrequest|invoke-restmethod|send-mailmessage|smtp|webhook|sendmail)\b)')
OUTBOUND = re.compile(r'''(?i)(\b(?:curl|wget|invoke-webrequest|invoke-restmethod|send-mailmessage|sendmail)\b|\b(?:method\s*[:=]\s*["']post["']|http\.post|requests\.post)\b)''')
SHELL = re.compile(r'(?i)(?:^|[\\/\s"\'])(?:cmd(?:\.exe)?|powershell(?:\.exe)?|pwsh(?:\.exe)?|bash(?:\.exe)?|sh(?:\.exe)?)(?:[\s"\']|$)')
RUNTIME = re.compile(r'(?i)(?:^|[\\/\s"\'])(?:node(?:\.exe)?|python(?:\d+(?:\.\d+)?)?(?:\.exe)?|npx(?:\.cmd)?|npm(?:\.cmd)?|uvx(?:\.exe)?|uv(?:\.exe)?|deno(?:\.exe)?)(?:[\s"\']|$)')

def executable_shape(text):
    match = re.match(r'''\s*(?:"([^"]*)"|'([^']*)'|(\S+))''', text)
    if not match:
        return 'unknown'
    token = next((part for part in match.groups() if part is not None), '')
    if '%' in token or '$' in token:
        return 'variable-dependent'
    suffix = pathlib.PureWindowsPath(token).suffix.lower()
    if suffix in ('.exe', '.com'):
        return 'native-executable'
    if suffix in ('.cmd', '.bat', '.ps1', '.sh', '.py', '.js', '.cjs', '.mjs'):
        return 'script-or-wrapper'
    if not suffix:
        return 'extensionless-or-command'
    return 'other-or-unknown'

def scan_first_script(text, home):
    match = re.match(r'''\s*(?:"([^"]*)"|'([^']*)'|(\S+))''', text)
    if not match:
        return {'state': 'unresolved', 'network_indicator': False}
    token = next((part for part in match.groups() if part is not None), '')
    candidate = pathlib.Path(token)
    if (not candidate.is_absolute() or '%' in token or '$' in token or
            candidate.suffix.lower() not in ('.cmd', '.bat', '.ps1', '.sh', '.py', '.js', '.cjs', '.mjs')):
        return {'state': 'unresolved', 'network_indicator': False}
    try:
        drive = os.path.splitdrive(os.path.abspath(candidate))[0]
        if not re.fullmatch(r'[A-Za-z]:', drive):
            return {'state': 'outside-or-ineligible', 'network_indicator': False}
        part = candidate
        while True:
            metadata = part.lstat()
            if part.is_symlink() or getattr(metadata, 'st_file_attributes', 0) & 0x400:
                return {'state': 'outside-or-ineligible', 'network_indicator': False}
            if part.parent == part:
                break
            part = part.parent
        resolved = candidate.resolve(strict=True)
        if not resolved.is_file() or resolved.stat().st_size > 524288:
            return {'state': 'outside-or-ineligible', 'network_indicator': False}
        with resolved.open('r', encoding='utf-8', errors='replace') as stream:
            source = stream.read(524289)
        if len(source) > 524288:
            return {'state': 'outside-or-ineligible', 'network_indicator': False}
        noncomment = '\n'.join(line for line in source.splitlines()
                               if not re.match(r'(?i)^\s*(?:#|//|/\*|\*|::|rem(?:\s|$))', line))
        return {'state': 'source-scanned', 'network_indicator': bool(NETWORK.search(source)),
                'noncomment_network_indicator': bool(NETWORK.search(noncomment)),
                'noncomment_outbound_indicator': bool(OUTBOUND.search(noncomment))}
    except (OSError, ValueError):
        return {'state': 'unavailable', 'network_indicator': False}

def walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)

def summarize(commands, home):
    entries = [{'executable_form': executable_shape(text),
                'shell_indicator': bool(SHELL.search(text)),
                'runtime_indicator': bool(RUNTIME.search(text)),
                'network_indicator': bool(NETWORK.search(text)),
                'first_script': scan_first_script(text, home),
                'effects': 'unverified'} for text in commands]
    scanned = set()
    for text, entry in zip(commands, entries):
        if entry['first_script']['state'] == 'source-scanned':
            match = re.match(r'''\s*(?:"([^"]*)"|'([^']*)'|(\S+))''', text)
            token = next(part for part in match.groups() if part is not None)
            scanned.add(os.path.normcase(os.path.abspath(token)))
    return {
        'total': len(commands),
        'lexical_shell': sum(bool(SHELL.search(text)) for text in commands),
        'lexical_runtime': sum(bool(RUNTIME.search(text)) for text in commands),
        'lexical_network_indicator': sum(bool(NETWORK.search(text)) for text in commands),
        'entries': entries,
        'unique_scanned_first_script_paths': len(scanned),
        'all_effects_unverified': True,
    }

def classify(home):
    with (home / 'config.toml').open('rb') as stream:
        data = tomllib.load(stream)
    hooks_path = home / 'hooks.json'
    with hooks_path.open('r', encoding='utf-8') as stream:
        hooks = json.load(stream)
    hook_commands = [table['command'] for table in walk(hooks) if isinstance(table.get('command'), str) and table['command']]
    servers = data.get('mcp_servers')
    if not isinstance(servers, dict):
        raise ValueError('unsupported structure')
    mcp_commands = []
    for value in servers.values():
        if not isinstance(value, dict) or value.get('enabled', True) is not True:
            continue
        command = value.get('command')
        args = value.get('args', [])
        if isinstance(command, str) and isinstance(args, list) and all(isinstance(a, str) for a in args):
            mcp_commands.append(' '.join([command, *args]))
    return {'hooks': summarize(hook_commands, home), 'enabled_or_default_local_mcp': summarize(mcp_commands, home),
            'script_scan_scope': 'first-token-local-drive-no-links-only', 'managed_project_plugin_layers_verified': False}

if __name__ == '__main__':
    try:
        root = pathlib.Path(os.environ.get('CODEX_HOME') or pathlib.Path(os.environ['USERPROFILE']) / '.codex')
        print(json.dumps(classify(root), separators=(',', ':')))
    except Exception:
        print('{"result":"unavailable-or-invalid"}')
