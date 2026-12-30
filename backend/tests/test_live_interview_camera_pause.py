import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from jose import jwt

from app.api import live_interview
from app.core.config import ALGORITHM, SECRET_KEY
from app.models.interview import Interview
from app.models.interview_question import Question
from app.models.interview_session import InterviewSession


class FakeWebSocket:
    def __init__(self, token, messages):
        self.token = token
        self.messages = messages
        self.sent = []

    async def accept(self):
        pass

    async def receive_json(self):
        return {"token": self.token, "camera_active": False}

    async def send_json(self, data):
        self.sent.append(data)

    async def iter_json(self):
        for message in self.messages:
            await asyncio.sleep(0)
            yield message

    async def close(self):
        pass


class FakeGeminiSession:
    def __init__(self):
        self.client_turns = []
        self.audio_inputs = []
        self.ending = asyncio.Event()

    async def send_client_content(self, turns, turn_complete):
        self.client_turns.append(turns)

    async def send_realtime_input(
        self,
        audio=None,
        audio_stream_end=False
    ):
        if audio is not None:
            self.audio_inputs.append(audio)
        if audio_stream_end:
            self.ending.set()

    def receive(self):
        return self._receive()

    async def _receive(self):
        while not self.ending.is_set():
            await asyncio.sleep(0.001)
            yield SimpleNamespace(server_content=None)

        yield SimpleNamespace(
            server_content=SimpleNamespace(
                interrupted=False,
                model_turn=None,
                input_transcription=None,
                output_transcription=None,
                turn_complete=True
            )
        )


class FakeLiveContext:
    def __init__(self, session):
        self.session = session

    async def __aenter__(self):
        return self.session

    async def __aexit__(self, exc_type, exc, traceback):
        return False


class LiveInterviewCameraPauseTests(unittest.TestCase):
    def test_pause_blocks_audio_and_resume_keeps_same_live_session(self):
        token = jwt.encode(
            {"sub": "11"},
            SECRET_KEY,
            algorithm=ALGORITHM
        )
        websocket = FakeWebSocket(token, [
            {"type": "audio", "data": "AA=="},
            {"type": "camera_resume"},
            {"type": "audio", "data": "AA=="},
            {"type": "camera_pause"},
            {"type": "audio", "data": "AA=="},
            {"type": "camera_resume"},
            {"type": "end"}
        ])

        interview_session = SimpleNamespace(
            id=8,
            interview_id=15
        )
        interview = SimpleNamespace(
            id=15,
            job_role="Software Engineer",
            experience_level="Intermediate",
            interview_type="Technical"
        )
        question = SimpleNamespace(question_text="Explain your design.")

        session_query = MagicMock()
        session_query.join.return_value.filter.return_value.first.return_value = (
            interview_session
        )
        interview_query = MagicMock()
        interview_query.filter.return_value.first.return_value = interview
        question_query = MagicMock()
        question_query.filter.return_value.order_by.return_value.all.return_value = (
            [question]
        )
        database = MagicMock()
        database.query.side_effect = [
            session_query,
            interview_query,
            question_query
        ]

        gemini_session = FakeGeminiSession()
        live_context = FakeLiveContext(gemini_session)

        with patch.object(
            live_interview,
            "SessionLocal",
            return_value=database
        ), patch.object(
            live_interview.client.aio.live,
            "connect",
            return_value=live_context
        ):
            asyncio.run(live_interview.live_interview(websocket, 8))

        self.assertEqual(len(gemini_session.audio_inputs), 1)
        self.assertEqual(len(gemini_session.client_turns), 3)
        self.assertEqual(
            [message["type"] for message in websocket.sent].count(
                "camera_paused"
            ),
            1
        )
        self.assertEqual(
            [message["type"] for message in websocket.sent].count(
                "camera_resumed"
            ),
            2
        )
        database.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
