
from app.database import engine

try:
    with engine.connect() as connection:
        print("PostgreSQL Connected Successfully!")
except Exception as error:
    print("Database Connection Failed!")
    print(error)
