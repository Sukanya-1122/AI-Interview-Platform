
import os
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types


# Load environment variables
BASE_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BASE_DIR / ".env")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

if not GEMINI_API_KEY:
    raise ValueError(
        "GEMINI_API_KEY is missing in backend/.env"
    )


# Initialize Gemini Live client
client = genai.Client(
    api_key=GEMINI_API_KEY,
    http_options={"api_version": "v1beta"}
)


# Live model
LIVE_MODEL = "gemini-4-live"


# AI interviewer instructions
INTERVIEWER_INSTRUCTIONS = """
You are a professional female AI interviewer.

Your role is to conduct realistic job interviews.

Instructions:
1. Greet the candidate professionally.
2. Ask one question at a time.
3. Listen carefully to the candidate's answers.
4. Ask relevant follow-up questions.
5. Maintain a professional and friendly tone.
6. Do not reveal evaluation scores during the interview.
7. Conduct the interview based on the selected job role.
8. Speak naturally and clearly.
"""


# Live session configuration
LIVE_CONFIG = types.LiveConnectConfig(
    response_modalities=["AUDIO"],

    system_instruction=types.Content(
        parts=[
            types.Part.from_text(
                text=INTERVIEWER_INSTRUCTIONS
            )
        ]
    ),

    speech_config=types.SpeechConfig(
        voice_config=types.VoiceConfig(
            prebuilt_voice_config=types.PrebuiltVoiceConfig(
                voice_name="Aoede"
            )
        )
    ),

    input_audio_transcription=types.AudioTranscriptionConfig(),

    output_audio_transcription=types.AudioTranscriptionConfig()
)
