import contextlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import manage_bots as manager


class ManagerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.bot_root = self.root / 'bots'
        self.bot_root.mkdir()
        self.patchers = [patch.object(manager, 'BACKUPS', self.root / 'backups'),
                         patch.object(manager.bots, 'BOTS_DIR', self.bot_root)]
        for item in self.patchers:
            item.start()
        directory = self.bot_root / 'my-test-bot'
        directory.mkdir()
        (directory / 'knowledge').mkdir()
        (directory / 'knowledge' / 'guide.txt').write_text('Original sample preparation guide')
        (directory / 'bot.json').write_text(json.dumps({'name': 'Test bot', 'scope': 'histology', 'access': 'public'}))
        (directory / 'sources.json').write_text('{}')
        (directory / 'instructions.md').write_text('Use documents.')
        self.bot = manager.bots.load_bot('my-test-bot')
        with contextlib.redirect_stdout(io.StringIO()):
            manager.bots.index_bot(self.bot)
        self.output = contextlib.redirect_stdout(io.StringIO())
        self.output.__enter__()

    def tearDown(self):
        self.output.__exit__(None, None, None)
        for item in reversed(self.patchers):
            item.stop()
        self.temp.cleanup()

    def test_create_generates_complete_bot_without_manual_configuration(self):
        import shutil
        (self.root / 'scripts').mkdir()
        shutil.copy2(Path(manager.__file__).with_name('bots.py'), self.root / 'scripts/bots.py')
        with patch.object(manager, 'ROOT', self.root), patch('builtins.input', side_effect=[
            'Histology', 'histology', 'BRIC tissue preparation', '', '', '', 'n'
        ]):
            manager.create()
        created = self.bot_root / 'histology'
        config = json.loads((created / 'bot.json').read_text())
        self.assertEqual(config['scope'], 'BRIC tissue preparation')
        self.assertEqual(config['access'], 'public')
        self.assertEqual(json.loads((created / 'index.json').read_text()), [])

    def test_import_copies_document_and_indexes_with_source(self):
        source = self.root / 'new.txt'
        source.write_text('New protocol with unique tissue instructions')
        with patch('builtins.input', side_effect=[str(source), 'https://example.org/protocol']):
            manager.change(self.bot, lambda: manager.add_document(self.bot))
        chunks = json.loads((self.bot.directory / 'index.json').read_text())
        self.assertTrue(any(c.get('url') == 'https://example.org/protocol' and 'unique tissue' in c['text'] for c in chunks))
        self.assertTrue(source.exists())

    def test_failed_index_restores_previous_files(self):
        original = (self.bot.directory / 'index.json').read_bytes()
        def operation():
            (self.bot.directory / 'knowledge' / 'bad.xyz').write_text('Unsupported')
            (self.bot.directory / 'instructions.md').write_text('Changed')
        with self.assertRaises(ValueError):
            manager.change(self.bot, operation)
        self.assertFalse((self.bot.directory / 'knowledge' / 'bad.xyz').exists())
        self.assertEqual((self.bot.directory / 'instructions.md').read_text(), 'Use documents.')
        self.assertEqual((self.bot.directory / 'index.json').read_bytes(), original)

    def test_remove_requires_exact_confirmation_and_restore_handles_hyphens(self):
        with patch('builtins.input', return_value='wrong'):
            manager.remove(self.bot)
        self.assertTrue(self.bot.directory.exists())
        with patch('builtins.input', return_value=self.bot.id):
            manager.remove(self.bot)
        self.assertFalse(self.bot.directory.exists())
        with patch('builtins.input', return_value='1'):
            manager.restore()
        self.assertTrue((self.bot.directory / 'knowledge' / 'guide.txt').exists())
        with patch('builtins.input', return_value='1'), self.assertRaises(ValueError):
            manager.restore()

    def test_remove_document_updates_index_and_manifest(self):
        (self.bot.directory / 'sources.json').write_text(json.dumps({'guide.txt': {'url': 'https://example.org'}}))
        with patch('builtins.input', side_effect=['1', 'y']):
            manager.change(self.bot, lambda: manager.remove_document(self.bot))
        self.assertEqual(json.loads((self.bot.directory / 'index.json').read_text()), [])
        self.assertEqual(json.loads((self.bot.directory / 'sources.json').read_text()), {})

    def test_unreadable_document_is_rejected(self):
        source = self.root / 'empty.txt'
        source.write_text('')
        with patch('builtins.input', return_value=str(source)), self.assertRaises(ValueError):
            manager.change(self.bot, lambda: manager.add_document(self.bot))
        self.assertFalse((self.bot.directory / 'knowledge' / 'empty.txt').exists())


if __name__ == '__main__':
    unittest.main()
