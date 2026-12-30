
import asyncio

from app.services.live_interview import (
    client,
    LIVE_MODEL,
    LIVE_CONFIG
)


async def test_connection():
    print("Testing Gemini Live service...")
    print("Model:", LIVE_MODEL)

    try:
        async with client.aio.live.connect(
            model=LIVE_MODEL,
            config=LIVE_CONFIG
        ) as session:

            print("SUCCESS: Gemini Live Connected!")

    except Exception as error:
        print("FAILED: Gemini Live connection error")
        print("Error type:", type(error).__name__)
        print("Error message:", str(error))


if __name__ == "__main__":
    asyncio.run(test_connection())
