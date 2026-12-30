
import asyncio

from google import genai
from google.genai import types

from app.services.live_interview import (
    client,
    LIVE_MODEL,
    LIVE_CONFIG
)


async def main():

    print("Connecting to Gemini Live...")

    try:
        async with client.aio.live.connect(
            model=LIVE_MODEL,
            config=LIVE_CONFIG
        ) as session:

            print("Gemini Live connected!")

            # Ask Alexandra to begin the interview
            await session.send_client_content(
                turns=types.Content(
                    role="user",
                    parts=[
                        types.Part.from_text(
                            text=(
                                "Please greet the candidate professionally "
                                "and begin the interview with a short welcome."
                            )
                        )
                    ]
                ),
                turn_complete=True
            )

            print("Waiting for Alexandra's response...")

            audio_received = False

            async with asyncio.timeout(45):
                async for response in session.receive():

                    server_content = response.server_content

                    if not server_content:
                        continue

                    # Check AI audio response
                    if server_content.model_turn:
                        for part in server_content.model_turn.parts:
                            if part.inline_data:
                                audio_received = True
                                print(
                                    "AI audio received:",
                                    len(part.inline_data.data),
                                    "bytes"
                                )

                    # Check AI speech transcription
                    if server_content.output_transcription:
                        print(
                            "Alexandra says:",
                            server_content.output_transcription.text
                        )

                    if server_content.turn_complete:
                        break

            if audio_received:
                print("SUCCESS: Alexandra generated audio!")
            else:
                print("No audio received. Check the model/configuration.")

    except Exception as error:
        print("Test failed:", type(error).__name__, str(error))


if __name__ == "__main__":
    asyncio.run(main())
