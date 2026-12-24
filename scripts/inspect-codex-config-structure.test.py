import contextlib
import importlib.util
import io
import json
import os
import pathlib
import tempfile
import unittest
from unittest import mock

spec = importlib.util.spec_from_file_location("inspect_codex_structure", pathlib.Path(__file__).with_name("inspect-codex-config-structure.py"))
subject = importlib.util.module_from_spec(spec)
spec.loader.exec_module(subject)


class ConfigStructureTest(unittest.TestCase):
    def test_only_aggregate_structure_is_emitted(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / "config.toml").write_text(
                '[features]\nhooks=true\n[mcp_servers.private_name]\ncommand="secret_command"\n'
                '[mcp_servers.disabled]\nenabled=false\nurl="https://secret.invalid"\n[hooks]\nflag=true\n', encoding="utf-8"
            )
            (root / "hooks.json").write_text(
                '{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"private secret"}]}]}}', encoding="utf-8"
            )
            out = io.StringIO()
            with mock.patch.dict(os.environ, {"CODEX_HOME": directory, "USERPROFILE": directory}), contextlib.redirect_stdout(out):
                subject.main()
            output = out.getvalue()
            for secret in ("private_name", "secret_command", "secret.invalid", "private secret"):
                self.assertNotIn(secret, output)
            result = json.loads(output)
            self.assertEqual(result["mcp_enabled_or_default"], 1)
            self.assertEqual(result["mcp_explicitly_disabled"], 1)
            self.assertEqual(result["user_hooks_json_command_count"], 1)
            self.assertTrue(result["user_hooks_json_session_start"])


if __name__ == "__main__":
    unittest.main()
