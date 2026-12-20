"""backend/translation.py -- DeepL-backed name translation. The original
version of this test file was lost (see docs/decisions.md); these tests cover
the module's actual, re-verified behaviour: no API key, a DeepL HTTP error,
and the success path.
"""
import unittest
from unittest.mock import MagicMock, patch

import httpx

from backend import translation
from backend.persistence import ServiceError


class TranslateNameTests(unittest.TestCase):
    def test_no_api_key_raises_translation_unavailable(self):
        with self.assertRaises(ServiceError) as ctx:
            translation.translate_name("kafedra", api_key="")
        self.assertEqual(ctx.exception.code, "translation_unavailable")
        self.assertEqual(ctx.exception.status, 503)

    def test_deepl_http_error_raises_translation_unavailable(self):
        with patch.object(httpx, "Client") as client_cls:
            client = client_cls.return_value.__enter__.return_value
            client.post.side_effect = httpx.ConnectError("boom")
            with self.assertRaises(ServiceError) as ctx:
                translation.translate_name("kafedra", api_key="dummy:fx")
            self.assertEqual(ctx.exception.code, "translation_unavailable")

    def test_success_returns_all_target_locales(self):
        def fake_post(url, headers, data):
            target = data["target_lang"].lower()
            response = MagicMock()
            response.raise_for_status.return_value = None
            response.json.return_value = {"translations": [{"text": f"{target}-translated"}]}
            return response

        with patch.object(httpx, "Client") as client_cls:
            client = client_cls.return_value.__enter__.return_value
            client.post.side_effect = fake_post
            result = translation.translate_name("kafedra", api_key="dummy:fx")
        self.assertEqual(result, {"ru": "ru-translated", "en": "en-translated", "ar": "ar-translated"})


if __name__ == "__main__":
    unittest.main()
