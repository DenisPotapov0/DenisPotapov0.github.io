import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app


class GameTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        config = patch.dict(app.app.config, DATABASE=Path(tmp.name)/"test.sqlite", TESTING=True)
        config.start()
        self.addCleanup(config.stop)
        self.client = app.app.test_client()

    def login(self):
        with patch.multiple(app, CLIENT="test", SECRET="test", CALLBACK="http://localhost/callback"):
            self.client.get('/login')
            with self.client.session_transaction() as session:
                state = session["state"]
            with patch('app.requests.post') as token, patch('app.requests.get') as info:
                token.return_value.json.return_value = {"access_token": "test"}
                info.return_value.json.return_value = {"id": 1, "login": "Player"}
                response = self.client.get('/callback', query_string={"state": state, "code": "test"})
                self.assertEqual(response.status_code, 302)
        self.headers = {"X-CSRF": self.client.get('/api/me').json["csrf"]}

    def test_guest(self):
        with self.client.get('/magic', follow_redirects=True) as response:
            self.assertIn(b'Void Rush', response.data)
        self.assertEqual(self.client.post('/api/start').status_code, 403)
        self.assertEqual(self.client.get('/callback?code=x').status_code, 400)

    def test_replay(self):
        self.login()
        self.assertEqual(self.client.post('/api/start').status_code, 403)
        with patch('app.secrets.randbits', return_value=3):
            run = self.client.post('/api/start', headers=self.headers, json={'portrait': False}).json

        def submit(inputs):
            return self.client.post('/api/finish', headers=self.headers, json={
                'id': run['id'], 'inputs': inputs, 'score': 999999})
        self.assertEqual(submit([[65536, 1]]).status_code, 400)
        self.assertEqual(submit([[16, 1]]).status_code, 400)
        # Holding fire to the right for the entire round destroys three ships.
        inputs = [[16, 657]]
        self.assertEqual(submit(inputs).json, {'best': 300, 'wave': 1, 'kills': 3, 'games': 1})
        self.assertEqual(submit(inputs).status_code, 409)
        self.assertEqual(self.client.get('/api/ranking').json,
                         [{'name': 'Player', 'best': 300, 'wave': 1}])
