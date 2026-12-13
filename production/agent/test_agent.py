import unittest
from unittest.mock import patch
from index import main_handler


class TestWorker(unittest.TestCase):
    @patch("index.post")
    def test_denied(self, post):
        post.side_effect = [{"ID": "1", "Lease": "2", "Prompt": "x"}, {"allow": False}, True]
        self.assertEqual(main_handler({}, None)["state"], "failed")
        self.assertEqual(post.call_count, 3)

    @patch("index.post")
    def test_verified(self, post):
        post.side_effect = [{"ID": "1", "Lease": "2", "Prompt": "demo"}, {"allow": True},
                            {"verified": True, "files": {}, "html": "...", "tokens": 9}, True]
        self.assertEqual(main_handler({}, None)["state"], "ready")
        self.assertEqual(post.call_args.args[2]["Tokens"], 9)
