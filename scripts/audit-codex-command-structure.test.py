import importlib.util
import json
import pathlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('audit', pathlib.Path(__file__).with_name('audit-codex-command-structure.py'))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

class AuditTest(unittest.TestCase):
    def test_counts_without_exposing_values(self):
        with tempfile.TemporaryDirectory() as temp:
            home = pathlib.Path(temp)
            (home / 'config.toml').write_text('[mcp_servers.secretname]\ncommand="node"\nargs=["secret-token", "https://example.invalid/private"]\n', encoding='utf-8')
            (home / 'hooks.json').write_text(json.dumps({'hooks': {'SessionStart': [{'command': 'powershell -c secret-hook'}]}}), encoding='utf-8')
            value = audit.classify(home)
            self.assertEqual(value['enabled_or_default_local_mcp']['total'], 1)
            self.assertEqual(value['enabled_or_default_local_mcp']['lexical_network_indicator'], 1)
            self.assertEqual(value['hooks']['lexical_shell'], 1)
            self.assertTrue(value['hooks']['all_effects_unverified'])
            rendered = json.dumps(value)
            for secret in ('secretname', 'secret-token', 'secret-hook', 'example.invalid'):
                self.assertNotIn(secret, rendered)

    def test_only_local_first_script_is_scanned_without_returning_content(self):
        with tempfile.TemporaryDirectory() as temp:
            home = pathlib.Path(temp)
            source = home / 'sample.cmd'
            source.write_text('curl https://secret.invalid/path\n', encoding='utf-8')
            result = audit.scan_first_script(f'"{source}" argument', home)
            self.assertEqual(result, {'state': 'source-scanned', 'network_indicator': True,
                                      'noncomment_network_indicator': True, 'noncomment_outbound_indicator': True})
            self.assertNotIn('secret.invalid', json.dumps(result))
            self.assertEqual(audit.scan_first_script('relative.cmd', home)['state'], 'unresolved')

if __name__ == '__main__':
    unittest.main()
