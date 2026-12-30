
import asyncio
import base64
import traceback

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from jose import jwt, JWTError

from app.database import SessionLocal
from app.models.interview import Interview
from app.models.interview_session import InterviewSession
from app.models.interview_question import Question
from app.core.config import SECRET_KEY, ALGORITHM

from app.services.live_interview import (
    client,
    LIVE_MODEL,
    LIVE_CONFIG
)

from google.genai import types


router = APIRouter(
    prefix="/live-interview",
    tags=["Live Interview"]
)


@router.websocket("/ws/{session_id}")
async def live_interview(websocket: WebSocket, session_id: int):

    await websocket.accept()
    print(f"WebSocket connected. Session ID: {session_id}")

    db = SessionLocal()
    sender = None
    receiver = None

    try:
        # STEP 1: Receive authentication token
        auth_data = await asyncio.wait_for(
            websocket.receive_json(),
            timeout=10
        )

        token = auth_data.get("token")
        camera_active = auth_data.get("camera_active") is True

        if not token:
            await websocket.send_json({
                "type": "error",
                "message": "Authentication token is required."
            })
            await websocket.close(code=1008)
            return

        # STEP 2: Validate JWT token
        try:
            payload = jwt.decode(
                token,
                SECRET_KEY,
                algorithms=[ALGORITHM]
            )

            user_id = int(payload.get("sub"))

        except (JWTError, TypeError, ValueError):

            await websocket.send_json({
                "type": "error",
                "message": "Invalid or expired token."
            })

            await websocket.close(code=1008)
            return

        print("Authentication successful.")

        # STEP 3: Verify session ownership
        interview_session = (
            db.query(InterviewSession)
            .join(
                Interview,
                InterviewSession.interview_id == Interview.id
            )
            .filter(
                InterviewSession.id == session_id,
                Interview.user_id == user_id,
                InterviewSession.session_status == "active"
            )
            .first()
        )

        if not interview_session:

            await websocket.send_json({
                "type": "error",
                "message": "Active interview session not found."
            })

            await websocket.close(code=1008)
            return

        # STEP 4: Get interview details
        interview = (
            db.query(Interview)
            .filter(
                Interview.id == interview_session.interview_id
            )
            .first()
        )

        if not interview:
            await websocket.send_json({
                "type": "error",
                "message": "Interview details not found."
            })
            await websocket.close(code=1008)
            return

        # STEP 5: Fetch interview questions
        questions = (
            db.query(Question)
            .filter(
                Question.interview_id == interview.id
            )
            .order_by(Question.sequence_number.asc())
            .all()
        )

        question_list = [
            question.question_text
            for question in questions
        ]

        if question_list:
            question_context = "\n".join(
                f"{index + 1}. {question}"
                for index, question in enumerate(question_list)
            )
        else:
            question_context = (
                "No predefined questions are available. "
                "Ask relevant questions based on the job role."
            )

        interview_context = f"""
        Conduct an interview with these details:

        Job Role: {interview.job_role}
        Experience Level: {interview.experience_level}
        Interview Type: {interview.interview_type}

        Interview Questions:
        {question_context}

        Instructions:
        1. Introduce yourself as Alexandra.
        2. Welcome the candidate professionally.
        3. Ask the candidate to introduce themselves first.
        4. Ask questions one at a time.
        5. Wait for answers before asking the next question.
        6. Ask relevant follow-up questions.
        7. Keep the conversation natural and professional.
        8. Do not reveal evaluation scores during the interview.
        9. Speak questions naturally using your voice.
        """

        await websocket.send_json({
            "type": "status",
            "message": "Authentication successful."
        })

        # STEP 6: Connect to Gemini Live
        print("Connecting to Gemini Live...")
        print("Gemini model:", LIVE_MODEL)

        async with client.aio.live.connect(
            model=LIVE_MODEL,
            config=LIVE_CONFIG
        ) as gemini_session:

            print("Gemini Live connected successfully!")

            camera_paused = asyncio.Event()
            if not camera_active:
                camera_paused.set()

            interview_started = False

            await websocket.send_json({
                "type": "status",
                "message": (
                    "Connected to Gemini Live."
                    if camera_active
                    else "Gemini Live connected. Waiting for camera."
                )
            })

            async def start_interview():
                nonlocal interview_started

                if interview_started:
                    return

                await gemini_session.send_client_content(
                    turns=types.Content(
                        role="user",
                        parts=[
                            types.Part.from_text(
                                text=(
                                    "Start the interview now. "
                                    "Use this context:\n"
                                    + interview_context
                                    + "\nGreet the candidate and ask "
                                    "them to introduce themselves. "
                                    "Ask only one question at a time."
                                )
                            )
                        ]
                    ),
                    turn_complete=True
                )
                interview_started = True

            if camera_active:
                await start_interview()
                print("Interview opening message sent.")

            # STEP 8: Send candidate audio
            ending = asyncio.Event()

            async def send_audio():

                print("Audio sender started.")

                async for message in websocket.iter_json():

                    message_type = message.get("type")

                    if message_type == "camera_pause":
                        if not camera_paused.is_set():
                            camera_paused.set()
                            if interview_started:
                                await gemini_session.send_client_content(
                                    turns=types.Content(
                                        role="user",
                                        parts=[
                                            types.Part.from_text(
                                                text=(
                                                    "The candidate camera is "
                                                    "temporarily unavailable. "
                                                    "Pause the interview and "
                                                    "wait for the candidate to "
                                                    "explicitly resume. Do not "
                                                    "ask another question or "
                                                    "advance the interview."
                                                )
                                            )
                                        ]
                                    ),
                                    turn_complete=True
                                )

                        await websocket.send_json({
                            "type": "camera_paused"
                        })
                        continue

                    if message_type == "camera_resume":
                        if camera_paused.is_set():
                            camera_paused.clear()
                            if interview_started:
                                await gemini_session.send_client_content(
                                    turns=types.Content(
                                        role="user",
                                        parts=[
                                            types.Part.from_text(
                                                text=(
                                                    "The candidate's camera is "
                                                    "active and they explicitly "
                                                    "resumed. Continue the same "
                                                    "interview from the exact "
                                                    "point where it paused. Do "
                                                    "not repeat completed "
                                                    "questions or skip the "
                                                    "current unanswered "
                                                    "question."
                                                )
                                            )
                                        ]
                                    ),
                                    turn_complete=True
                                )
                            else:
                                await start_interview()

                        await websocket.send_json({
                            "type": "camera_resumed"
                        })
                        continue

                    if message_type == "audio":
                        if camera_paused.is_set() or not interview_started:
                            continue

                        audio_data = message.get("data")

                        if not audio_data:
                            continue

                        try:
                            audio_bytes = base64.b64decode(
                                audio_data,
                                validate=True
                            )

                            if len(audio_bytes) > 65536:
                                print("Audio chunk too large.")
                                continue

                            await gemini_session.send_realtime_input(
                                audio=types.Blob(
                                    data=audio_bytes,
                                    mime_type="audio/pcm;rate=16000"
                                )
                            )

                        except (ValueError, TypeError):
                            print("Invalid audio data received.")

                    elif message_type == "end":
                        print("Candidate ended audio stream.")
                        camera_paused.clear()
                        ending.set()
                        await gemini_session.send_realtime_input(
                            audio_stream_end=True
                        )
                        break

            # STEP 9: Receive Gemini responses
            async def receive_audio():

                print("Audio receiver started.")

                while True:

                    async for response in gemini_session.receive():

                        server_content = response.server_content

                        if not server_content:
                            continue

                        if camera_paused.is_set():
                            continue

                        if server_content.interrupted:

                            await websocket.send_json({
                                "type": "interrupted"
                            })

                            continue

                        if server_content.model_turn:

                            for part in server_content.model_turn.parts:

                                if part.inline_data:

                                    audio_base64 = base64.b64encode(
                                        part.inline_data.data
                                    ).decode("utf-8")

                                    await websocket.send_json({
                                        "type": "audio",
                                        "data": audio_base64
                                    })

                        if server_content.input_transcription:

                            await websocket.send_json({
                                "type": "input_transcript",
                                "text": server_content.input_transcription.text
                            })

                        if server_content.output_transcription:

                            await websocket.send_json({
                                "type": "output_transcript",
                                "text": server_content.output_transcription.text
                            })

                        if ending.is_set() and server_content.turn_complete:
                            await websocket.send_json({
                                "type": "ended"
                            })
                            return

                    print(
                        "Gemini response turn completed. "
                        "Listening for next turn..."
                    )

            # STEP 10: Run both tasks
            sender = asyncio.create_task(send_audio())
            receiver = asyncio.create_task(receive_audio())

            done, pending = await asyncio.wait(
                [sender, receiver],
                return_when=asyncio.FIRST_COMPLETED
            )

            if ending.is_set() and receiver in pending:
                try:
                    await asyncio.wait_for(receiver, timeout=15)
                except asyncio.TimeoutError:
                    print(
                        "Gemini final interview turn timed out while "
                        "waiting for transcription."
                    )

            # STEP 11: Diagnostic logging
            done = {
                task for task in (sender, receiver)
                if task.done()
            }

            for task in done:

                task_name = (
                    "Audio sender" if task is sender
                    else "Audio receiver"
                )

                print(f"{task_name} completed!")
                print("Cancelled:", task.cancelled())

                if not task.cancelled():
                    print("Exception:", task.exception())

            # STEP 12: Cancel tasks that did not finish the final turn.
            for task in (sender, receiver):
                if not task.done():
                    task.cancel()

            pending = [
                task for task in (sender, receiver)
                if not task.done()
            ]

            for task in pending:
                task.cancel()

            await asyncio.gather(
                *pending,
                return_exceptions=True
            )

    except WebSocketDisconnect:

        print("Candidate disconnected from live interview.")

    except asyncio.TimeoutError:

        print("WebSocket authentication timed out.")

        try:
            await websocket.send_json({
                "type": "error",
                "message": "Authentication timed out."
            })
        except Exception:
            pass

    except Exception as error:

        print("\n========== LIVE INTERVIEW ERROR ==========")
        print("Error type:", type(error).__name__)
        print("Error message:", str(error))
        traceback.print_exc()
        print("===========================================\n")

        try:
            await websocket.send_json({
                "type": "error",
                "message": f"{type(error).__name__}: {str(error)}"
            })
        except Exception:
            pass

    finally:

        for task in (sender, receiver):

            if task and not task.done():
                task.cancel()

        tasks = [
            task for task in (sender, receiver)
            if task is not None
        ]

        if tasks:
            await asyncio.gather(
                *tasks,
                return_exceptions=True
            )

        db.close()

        try:
            await websocket.close()
        except Exception:
            pass

        print(
            f"WebSocket cleanup completed. Session ID: {session_id}"
        )
