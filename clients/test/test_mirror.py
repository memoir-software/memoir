import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


module_spec = importlib.util.spec_from_file_location(
    'mirror', Path(__file__).resolve().parents[1] / 'obsidian' / 'mirror.py')
mirror = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(mirror)


def snapshot(body):
    return {
        'format': 'memoir-current-pages-1',
        'memoir': {'id': 'workshop', 'name': 'Workshop', 'index': 'index'},
        'pages': [
            {'id': 'index', 'memoir': 'workshop', 'title': 'Index', 'body': body, 'links': [], 'parent': None},
            {'id': 'second', 'memoir': 'workshop', 'title': 'Second', 'body': body, 'links': [], 'parent': 'index'},
        ],
    }


class InterruptedRefresh(unittest.TestCase):
    def test_retry_recognizes_completed_writes_and_preserves_a_later_local_edit(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            mirror.publish_memory(root, snapshot('Original'), 1, {})
            replace = mirror.atomic_write

            def stop_before_second(path, text):
                if path.name == 'Second.md':
                    raise OSError('simulated interruption')
                replace(path, text)

            with patch.object(mirror, 'atomic_write', side_effect=stop_before_second):
                with self.assertRaisesRegex(OSError, 'simulated'):
                    mirror.publish_memory(root, snapshot('Updated'), 2, {})

            index = root / 'Workshop/Index.md'
            second = root / 'Workshop/Second.md'
            self.assertIn('Updated', index.read_text())
            self.assertIn('Original', second.read_text())
            partially_written = index.read_text()
            index.write_text('Local edit.')
            with self.assertRaisesRegex(ValueError, 'changed or added'):
                mirror.publish_memory(root, snapshot('Later'), 3, {})
            self.assertEqual(index.read_text(), 'Local edit.')
            index.write_text(partially_written)
            mirror.publish_memory(root, snapshot('Later'), 3, {})
            self.assertIn('Later', index.read_text())
            self.assertIn('Later', second.read_text())
            self.assertNotIn('pending', mirror.read_marker(index.parent))
