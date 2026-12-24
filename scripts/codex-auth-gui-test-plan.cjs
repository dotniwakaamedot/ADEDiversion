'use strict';

// Test-only plan builder. It does not read config, credentials, spawn processes,
// modify settings, log arguments, or launch Codex/Electron.
const FIXED_PROMPT = 'ツールを使わずに、PROBE_REPLY_42 とだけ返答してください。';

function buildTestLaunch(mcpNames) {
  if (!Array.isArray(mcpNames) || mcpNames.length > 100 ||
      mcpNames.some(name => typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(name)) ||
      new Set(mcpNames).size !== mcpNames.length) throw new Error('Invalid MCP names');
  const args = [
    '--sandbox', 'read-only', '--ask-for-approval', 'on-request',
    '--disable', 'hooks', '--disable', 'plugins', '--disable', 'apps',
    '-c', 'notify=[]'
  ];
  for (const name of mcpNames) args.push('-c', `mcp_servers.${name}.enabled=false`);
  return { args, prompt: FIXED_PROMPT };
}

module.exports = { buildTestLaunch };
