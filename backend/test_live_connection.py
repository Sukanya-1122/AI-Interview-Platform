
import asyncio
from app.services.live_interview import (
    client,
    LIVE_MODEL,
    LIVE_CONFIG
)

async def test_connection():
    print("Testing Gemini Live connection...")

    try:
        async with client.aio.live.connect(
            model=LIVE_MODEL,
            config=LIVE_CONFIG
        ) as session:
            print("Gemini Live connection successful!")

    except Exception as error:
        print("Connection failed:")
        print(type(error).__name__, str(error))

    finally:
        await client.aio.aclose()


if __name__ == "__main__":
    asyncio.run(test_connection())
