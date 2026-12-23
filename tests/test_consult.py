
import json
import unittest
from pathlib import Path
from unittest.mock import patch
import subprocess
import sys
import tempfile
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server

class ConsultTests(unittest.TestCase):
    def test_local_notes_are_separate_and_require_a_matching_record(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, "ARCHIVE", Path(tmp)):
            notes = Path(tmp) / "reviews"
            self.assertEqual(server.saved_reviews(), {})
            notes.mkdir()
            for key in ["review-1","review-2","review-3","review-4"]:
                (notes / (key + ".json")).write_text('{"steps": []}')
                if key != "review-2":
                    (Path(tmp) / (key + ".json")).write_text('{"actions":[]}')
            (notes / "review-3.json").write_text('{"steps":')
            (notes / "review-4.json").write_text('{"steps": [NaN]}')
            self.assertEqual(server.saved_reviews(), {"review-1":{"steps":[]}})
            self.assertEqual((Path(tmp) / "review-1.json").read_text(), '{"actions":[]}')

    @patch('server.cli_path', return_value='/example/codex')
    @patch('server.subprocess.run')
    def test_cli(self, run, cli):
        prompt='请评估我这一手出牌是否合适。'
        run.return_value=subprocess.CompletedProcess([],0,stdout='建议',stderr='')
        self.assertEqual(server.consult(prompt),{'answer':'建议'})
        args,opts=run.call_args
        self.assertEqual(opts['input'],prompt)
        self.assertNotIn(prompt,args[0])
        self.assertNotIn('shell',opts)
        self.assertIn('read-only',args[0])
        self.assertIn('--ephemeral',args[0])
        self.assertIn('--ignore-user-config',args[0])
        self.assertIn('--no-subagents',args[0])
        self.assertIn('shell_tool',args[0])
        self.assertIn('web_search="disabled"',args[0])
        self.assertEqual(opts['timeout'],285)
        self.assertNotEqual(str(server.ARCHIVE),opts['cwd'])

    @patch('server.cli_path', return_value='/example/codex')
    @patch('server.subprocess.run')
    def test_no_request_and_error(self, run, cli):
        self.assertIn('error',server.consult('短'))
        run.assert_not_called()
        run.return_value=subprocess.CompletedProcess([],1,stdout='',stderr='private error')
        answer=server.consult('请评估我这一手出牌是否合适。')
        self.assertNotIn('private error',answer['error'])

    @patch('server.cli_path', return_value='/example/codex')
    @patch('server.subprocess.run')
    def test_failure_messages_never_include_diagnostics(self, run, cli):
        for detail, hint in [
            ('401 Unauthorized, reconnecting', '登录'),
            ('refresh_token_reused', '登录'),
            ('error sending request for url', '网络'),
            ('Stream disconnected before completion', '网络'),
            ('429 Too Many Requests', '额度'),
            ('usage_limit_reached', '额度'),
            ("unexpected argument '--no-subagents' found", '参数'),
            ('unknown option', '参数'),
            ('unexpected problem', '未能完成'),
        ]:
            with self.subTest(detail=detail):
                run.return_value = subprocess.CompletedProcess(
                    [], 1, stdout='PRIVATE OUTPUT', stderr=detail + ' PRIVATE DETAIL')
                answer = server.consult('请分别比较两种不同的出牌方案。')
                self.assertEqual(set(answer), {'error'})
                self.assertIn(hint, answer['error'])
                self.assertNotIn('PRIVATE', answer['error'])

    @patch('server.cli_path', return_value='/example/codex')
    @patch('server.subprocess.run')
    def test_timeout_and_start_failure_release_lock(self, run, cli):
        prompt = '请分别比较两种不同的出牌方案。'
        run.side_effect = [
            subprocess.TimeoutExpired('PRIVATE', 285, stderr='PRIVATE'),
            OSError('PRIVATE'),
            subprocess.CompletedProcess([], 0, stdout='   ', stderr='PRIVATE'),
            subprocess.CompletedProcess([], 0, stdout='建议', stderr=''),
        ]
        with server.CODEX_LOCK:
            self.assertIn('处理中', server.consult(prompt)['error'])
            run.assert_not_called()
        for hint in ['285 秒', '无法启动', '未返回']:
            answer = server.consult(prompt)
            self.assertIn(hint, answer['error'])
            self.assertNotIn('PRIVATE', answer['error'])
        self.assertEqual(server.consult(prompt), {'answer': '建议'})

    @patch('server.cli_path', return_value='/example/codex')
    @patch('server.subprocess.run')
    def test_long_json_preserved_or_rejected_in_full(self, run, cli):
        prompt = '请逐手分析我的实战决策并提供总评。'
        for size in [16001, 60000, 60001]:
            with self.subTest(size=size):
                template = '{"summary":"","steps":[]}'
                raw = template.replace('""', '"' + '评' * (size-len(template)) + '"')
                run.return_value = subprocess.CompletedProcess([], 0, stdout=raw+'\n', stderr='')
                answer = server.consult(prompt)
                if size <= 60000:
                    self.assertEqual(json.loads(answer['answer']), json.loads(raw))
                else:
                    self.assertEqual(set(answer), {'error'})
                    self.assertIn('60000', answer['error'])

    def test_deep_review_moves_and_rolls_back_with_record(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, 'ARCHIVE', Path(tmp)):
            root = Path(tmp)
            data = {'id': 'review-5', 'revision': 1}
            path = root / 'review-5.json'
            path.write_text(json.dumps(data))
            trash = root / '.trash' / data['id']
            deep = root / 'deep' / path.name
            deep.parent.mkdir()
            deep.write_text('{"views":{}}')
            replace = server.os.replace

            def fail_main(source, target):
                if source == path:
                    raise OSError('synthetic write failure')
                replace(source, target)

            with patch('server.os.replace', side_effect=fail_main), self.assertRaises(OSError):
                server.remove_record(data)
            self.assertTrue(path.exists())
            self.assertTrue(deep.exists())
            server.remove_record(data)
            self.assertFalse(deep.exists())
            self.assertEqual((trash / 'deep' / path.name).read_text(), '{"views":{}}')
