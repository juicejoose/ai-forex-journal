"""Model selection shared by journals, setup assessments and trade reviews."""

import os


def openai_model() -> str:
    # The app loads .env after importing its routers.
    return os.getenv("OPENAI_MODEL", "gpt-6.2-sol")
